import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFeed, parseKev, parseAdvisories, merge, classify, localDateAndHour, instantMessages } from '../lib.mjs';
import { sendPush } from '../push.mjs';

const src = { name: 'X', category: 'os', url: 'https://x.test/feed' };
const now = new Date('2026-12-26T06:00:00Z');
const state = () => ({ seen: {}, sources: [], instant: [], digest: [], lastDigest: '' });
const item = (id, over = {}) => ({ id, title: id, url: 'https://x.test', published: '2026-12-25T00:00:00Z',
  source: 'X', category: 'os', kind: 'feature', critical: false, ...over });

test('parses RSS', () => {
  const [a] = parseFeed('<rss><channel><item><title>Fix &amp; more</title><link>https://x.test/1</link><pubDate>Tue, 22 Dec 2026 10:00:00 PST</pubDate><description><![CDATA[<p>CVE-2026-1234</p>]]></description></item></channel></rss>', src);
  assert.equal(a.title, 'Fix & more');
  assert.equal(a.summary, 'CVE-2026-1234');
  assert.equal(a.kind, 'vulnerability');
});

test('parses Atom and prefixes release names', () => {
  const [a] = parseFeed('<feed><entry><title>v1.2.0</title><link rel="alternate" href="https://x.test/r"/><updated>2026-12-20T00:00:00Z</updated></entry></feed>',
    { ...src, url: 'https://x.test/releases.atom' });
  assert.equal(a.title, 'X v1.2.0');
  assert.equal(a.url, 'https://x.test/r');
});

test('rejects HTML pages and unsafe links', () => {
  assert.throws(() => parseFeed('<html><body>blocked</body></html>', src));
  assert.equal(parseFeed('<rss><channel><item><title>a</title><link>javascript:alert(1)</link><pubDate>2026-12-20</pubDate></item></channel></rss>', src).length, 0);
});

test('flags exploited issues as critical', () => {
  assert.equal(classify('Chrome update', 'An exploit exists in the wild').critical, true);
  assert.equal(classify('New dark mode', '').kind, 'feature');
});

test('parses KEV and advisories', () => {
  const [k] = parseKev({ vulnerabilities: [{ cveID: 'CVE-2026-1', vulnerabilityName: 'n', shortDescription: 'd', dateAdded: '2026-12-20', vendorProject: 'Apple', product: 'iOS' }] });
  assert.deepEqual([k.category, k.critical], ['os', true]);
  const [g] = parseAdvisories([{ ghsa_id: 'GHSA-1', summary: 's', severity: 'high', html_url: 'https://x.test', published_at: '2026-12-20T00:00:00Z', vulnerabilities: [{ package: { name: 'left-pad' } }] }]);
  assert.deepEqual([g.title, g.critical], ['left-pad: s', false]);
});

test('first fetch is silent, later items alert once', () => {
  const s = state();
  let feed = merge(s, [], [item('a', { critical: true })], now);
  assert.equal(s.instant.length, 0);
  const next = [item('a', { critical: true }), item('b', { critical: true }), item('c')];
  feed = merge(s, feed, next, now);
  feed = merge(s, feed, next, now);
  assert.deepEqual([s.instant.map((i) => i.id), s.digest.map((i) => i.id), feed.length], [['b'], ['c'], 3]);
});

test('ignores old items', () => {
  assert.equal(merge(state(), [], [item('o', { published: '2026-01-01T00:00:00Z' })], now).length, 0);
});

test('uses local time for the digest', () => {
  assert.deepEqual(localDateAndHour(new Date('2026-12-25T20:00:00Z'), 'Asia/Kolkata'), { date: '2026-12-26', hour: 1 });
});

test('caps instant pushes', () => {
  assert.equal(instantMessages(Array.from({ length: 9 }, (_, i) => item(`${i}`))).length, 6);
});

test('push throws when rejected', async () => {
  const fake = async () => ({ ok: true, json: async () => ({ data: [{ status: 'error', message: 'bad' }] }) });
  await assert.rejects(sendPush([{ title: 't' }], ['tok'], undefined, fake));
});
