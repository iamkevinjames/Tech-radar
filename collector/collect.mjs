import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { parseFeed, parseKev, parseAdvisories, merge, localDateAndHour, instantMessages, digestMessage } from './lib.mjs';
import { sendPush } from './push.mjs';

const root = new URL('../data/', import.meta.url);
const { TIMEZONE = 'Asia/Kolkata', DIGEST_HOUR = '9', GITHUB_TOKEN, EXPO_PUSH_TOKEN = '', EXPO_ACCESS_TOKEN } = process.env;

const readJson = async (name, fallback) => {
  try {
    return JSON.parse(await readFile(new URL(name, root), 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return fallback;
    throw e;
  }
};

const get = async (url, headers = {}) => {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'tech-radar/1.0', ...headers },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res;
};

const { feeds } = JSON.parse(await readFile(new URL('./sources.json', import.meta.url), 'utf8'));
const jobs = [
  ...feeds.map((s) => [s.name, async () => parseFeed(await (await get(s.url)).text(), s)]),
  ['CISA KEV', async () => parseKev(await (await get('https://raw.githubusercontent.com/cisagov/kev-data/develop/known_exploited_vulnerabilities.json')).json())],
  ['GitHub Advisories', async () => {
    const headers = { Accept: 'application/vnd.github+json', ...(GITHUB_TOKEN ? { Authorization: `Bearer ${GITHUB_TOKEN}` } : {}) };
    const pages = await Promise.all(['critical', 'high'].map(async (sev) =>
      (await get(`https://api.github.com/advisories?type=reviewed&severity=${sev}&sort=published&per_page=50`, headers)).json()));
    return parseAdvisories(pages.flat());
  }],
];

const results = await Promise.allSettled(jobs.map(([, run]) => run()));
const fetched = [];
const failed = [];
results.forEach((r, i) => {
  const name = jobs[i][0];
  if (r.status === 'fulfilled') {
    console.log(`ok    ${name}: ${r.value.length}`);
    fetched.push(...r.value);
  } else {
    console.warn(`FAIL  ${name}: ${r.reason.message}`);
    failed.push(name);
  }
});
if (failed.length === jobs.length) throw new Error('every source failed');

const state = await readJson('state.json', { seen: {}, sources: [], instant: [], digest: [], lastDigest: '' });
const old = await readJson('feed.json', { items: [] });
const items = merge(state, old.items, fetched);

const tokens = EXPO_PUSH_TOKEN.split(',').map((s) => s.trim()).filter(Boolean);
const attempt = async (messages, onSent) => {
  try {
    await sendPush(messages, tokens, EXPO_ACCESS_TOKEN);
    onSent();
  } catch (e) {
    console.warn(`Push failed, will retry next run: ${e.message}`);
    process.exitCode = 1;
  }
};

if (tokens.length) {
  if (state.instant.length) await attempt(instantMessages(state.instant), () => { state.instant = []; });
  const { date, hour } = localDateAndHour(new Date(), TIMEZONE);
  if (state.digest.length && hour >= Number(DIGEST_HOUR) && state.lastDigest !== date) {
    await attempt([digestMessage(state.digest)], () => { state.digest = []; state.lastDigest = date; });
  }
} else {
  console.log('EXPO_PUSH_TOKEN not set: collecting only, no notifications.');
}

await mkdir(root, { recursive: true });
await writeFile(new URL('feed.json', root), JSON.stringify({ updatedAt: new Date().toISOString(), failed, items }, null, 1));
await writeFile(new URL('state.json', root), JSON.stringify(state));
console.log(`${items.length} items in feed`);
