import { XMLParser } from 'fast-xml-parser';

const DAY = 86_400_000;
const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  processEntities: true,
  htmlEntities: true,
});

const list = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
const text = (v) => String(typeof v === 'object' && v !== null ? (v['#text'] ?? '') : (v ?? ''));
const clean = (v, max = 280) =>
  text(v).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const iso = (v) => {
  const t = Date.parse(text(v));
  return Number.isNaN(t) ? null : new Date(t).toISOString();
};
const webUrl = (v) => (/^https?:\/\//i.test(v) ? v : '');

const SECURITY = /CVE-\d{4}-\d+|GHSA-|vulnerabilit|security (update|release|fix|patch|advisory|bulletin)|zero.?day|remote code execution|actively exploited/i;
const CRITICAL = /actively exploited|exploit(s)? (for .{0,40})?exists? in the wild|exploited in the wild|zero.?day/i;

export function classify(title, summary) {
  const s = `${title} ${summary}`;
  const critical = CRITICAL.test(s);
  return { kind: critical || SECURITY.test(s) ? 'vulnerability' : 'feature', critical };
}

/** Parses RSS 2.0 or Atom. Entries without a date or web link are skipped. */
export function parseFeed(xml, source) {
  const doc = parser.parse(xml);
  const entries = doc.rss ? list(doc.rss.channel?.item) : list(doc.feed?.entry);
  if (!doc.rss && !doc.feed) throw new Error('not an RSS or Atom feed');
  return entries.flatMap((e) => {
    const links = list(e.link);
    const link = links.find((l) => l?.['@_rel'] === 'alternate') ?? links[0];
    const url = webUrl(typeof link === 'object' ? (link['@_href'] ?? '') : text(link));
    const published = iso(e.pubDate ?? e.published ?? e.updated);
    let title = clean(e.title, 200);
    if (!url || !published || !title) return [];
    // GitHub release titles are often just a version number.
    if (source.url.endsWith('releases.atom')) title = `${source.name} ${title}`;
    const summary = clean(e.description ?? e.summary ?? e.content);
    // Apple reuses one link for many releases, so the title is part of the id.
    return [{ id: `${url}|${title}`, title, summary, url, published,
      source: source.name, category: source.category, ...classify(title, summary) }];
  });
}

const VENDORS = [
  ['os', /apple|microsoft windows|android|linux|google chrom|chromium|mozilla|webkit/i],
  ['cloud', /amazon|aws|azure|docker|kubernetes|vmware|citrix|fortinet|cisco|ivanti|apache|nginx|jenkins|gitlab/i],
  ['ai', /openai|anthropic|langchain|ollama|hugging ?face|pytorch|tensorflow|litellm|langflow/i],
  ['languages', /node\.?js|python|php|oracle java|openjdk|ruby|rust|golang|react|django|spring|next\.js/i],
];
export const vendorCategory = (s) => VENDORS.find(([, re]) => re.test(s))?.[0] ?? 'other';

/** CISA Known Exploited Vulnerabilities: every entry is being exploited. */
export function parseKev(json) {
  return json.vulnerabilities.map((v) => ({
    id: v.cveID,
    title: `${v.cveID}: ${v.vulnerabilityName}`,
    summary: clean(v.shortDescription),
    url: `https://nvd.nist.gov/vuln/detail/${encodeURIComponent(v.cveID)}`,
    published: new Date(v.dateAdded).toISOString(),
    source: 'CISA KEV',
    category: vendorCategory(`${v.vendorProject} ${v.product}`),
    kind: 'vulnerability',
    critical: true,
  }));
}

/** GitHub reviewed advisories for open-source packages. */
export function parseAdvisories(json) {
  return json
    .filter((a) => !a.withdrawn_at)
    .map((a) => {
      const pkgs = (a.vulnerabilities ?? []).map((v) => v.package?.name).filter(Boolean);
      return {
        id: a.ghsa_id,
        title: clean(`${pkgs[0] ? `${pkgs[0]}: ` : ''}${a.summary}`, 200),
        summary: clean(a.description),
        url: a.html_url,
        published: new Date(a.published_at).toISOString(),
        source: 'GitHub Advisories',
        category: vendorCategory(pkgs.join(' ')) === 'ai' ? 'ai' : 'languages',
        kind: 'vulnerability',
        critical: a.severity === 'critical',
      };
    });
}

/**
 * Adds unseen items to the feed and queues alerts.
 * A source's first successful fetch is recorded silently, to avoid a flood.
 */
export function merge(state, feed, fetched, now = new Date()) {
  const t = now.getTime();
  const fresh = fetched.filter((i) => t - Date.parse(i.published) < 14 * DAY);
  const added = [];
  for (const item of fresh) {
    if (!state.seen[item.id]) {
      added.push(item);
      const announce = state.sources.includes(item.source) && item.category !== 'other';
      if (announce) (item.critical ? state.instant : state.digest).push(item);
    }
    state.seen[item.id] = now.toISOString(); // refreshed while still listed
  }
  state.sources = [...new Set([...state.sources, ...fetched.map((i) => i.source)])];
  for (const [id, at] of Object.entries(state.seen)) {
    if (t - Date.parse(at) > 30 * DAY) delete state.seen[id];
  }
  state.instant = state.instant.filter((i) => t - Date.parse(i.published) < 3 * DAY);
  state.digest = state.digest.slice(-500);
  const byId = new Map([...feed, ...added].map((i) => [i.id, i]));
  return [...byId.values()]
    .filter((i) => t - Date.parse(i.published) < 14 * DAY)
    .sort((a, b) => b.published.localeCompare(a.published))
    .slice(0, 400);
}

export function localDateAndHour(now, timeZone) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23',
    }).formatToParts(now).map((x) => [x.type, x.value]),
  );
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
}

export function instantMessages(items) {
  const one = items.slice(0, 5).map((i) => ({
    title: `Critical: ${i.source}`,
    body: i.title.slice(0, 170),
    data: { url: i.url },
    priority: 'high',
    channelId: 'critical',
  }));
  if (items.length > 5) {
    one.push({ title: 'More critical issues', body: `${items.length - 5} more in the app`,
      data: {}, priority: 'high', channelId: 'critical' });
  }
  return one;
}

export function digestMessage(items) {
  const vulns = items.filter((i) => i.kind === 'vulnerability').length;
  return {
    title: `Daily digest: ${vulns} security, ${items.length - vulns} new features`,
    body: items.slice(-3).map((i) => i.title).join(' • ').slice(0, 170),
    data: {},
    channelId: 'digest',
  };
}
