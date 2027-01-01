// Issues #51–#57, #62, #66, #67: reading roles off careers pages, leaving companies out,
// culture links and news feeds, and role categories. No network, no database.
import test from 'node:test';
import assert from 'node:assert/strict';
import { extractPageRoles, isHomepage, redirectedHome, careersAddress } from '../src/pageroles.ts';
import { exclusionReason, exclusions, REASONS } from '../src/curate.ts';
import { cultureLink, announcedFeeds, newsPages, parseFeed, websiteVariants } from '../src/enrich.ts';
import { categoriesOf, CATEGORIES } from '../../web/categories.ts';
import { passesCodeFilter, DEFAULT_PROFILE } from '../../web/filters.ts';
import type { SeedCompany } from '../src/types.ts';

test('roles under headings with an Apply link are read from a careers page (folotop, #54)', () => {
  const html = `<html><body><nav><a href="/">Home</a><a href="/careers">Careers</a></nav>
    <h1>Join our team</h1><p>We are a small remote company.</p>
    <h2>Content Writer</h2><p>Write things.</p><a href="https://forms.example.com/writer">Apply Here</a>
    <h2>Marketing Specialist</h2><p>Market things.</p><a href="https://forms.example.com/marketing">Apply Here</a>
  </body></html>`;
  const r = extractPageRoles(html, 'https://folotop.example/careers');
  assert.equal(r.method, 'apply-links');
  assert.deepEqual(r.roles!.map((x) => x.title), ['Content Writer', 'Marketing Specialist']);
  assert.equal(r.none, false);
});

test('a careers page that says it has no openings says so (honeybadger, #55)', () => {
  const html = '<html><body><h1>Careers at Honeybadger</h1><p>We don\'t currently have any openings, but check back soon!</p></body></html>';
  const r = extractPageRoles(html, 'https://www.honeybadger.io/careers/');
  assert.deepEqual(r, { roles: [], none: true, method: 'none-phrase' });
});

test('schema.org JobPosting data wins', () => {
  const ld = { '@context': 'https://schema.org', '@type': 'JobPosting', title: 'Support Lead', url: 'https://ex.com/jobs/1' };
  const html = `<html><head><script type="application/ld+json">${JSON.stringify(ld)}</script></head><body><h2>Other</h2></body></html>`;
  const r = extractPageRoles(html, 'https://ex.com/careers');
  assert.equal(r.method, 'jsonld');
  assert.equal(r.roles![0].title, 'Support Lead');
});

test('a page it cannot read gives no answer rather than a guess', () => {
  const r = extractPageRoles('<html><body><div id="root"></div></body></html>', 'https://ex.com/careers');
  assert.deepEqual(r, { roles: null, none: false, method: null });
});

test('front pages and redirects home are not careers pages (baremetrics, #51)', () => {
  assert.equal(isHomepage('https://baremetrics.com/'), true);
  assert.equal(isHomepage('https://example.com/en/'), true);
  assert.equal(isHomepage('https://careers.example.com/'), false, 'a careers subdomain is a careers page');
  assert.equal(isHomepage('https://example.com/careers'), false);
  assert.equal(redirectedHome('https://baremetrics.com/jobs', 'https://baremetrics.com/'), true);
  assert.equal(redirectedHome('https://example.com/', 'https://example.com/'), false, 'only a careers address that ends up home counts');
  assert.equal(careersAddress('https://example.com/about/careers'), true);
  assert.equal(careersAddress('https://example.com/blog/hiring-tips-2024'), false);
});

test('companies are left out when hybrid, without a careers page, or listed by hand (#52, #56, #63)', () => {
  const co = (id: string, remote = 'fully_remote', extra = {}) => ({ id, remote_model: { value: remote }, ...extra }) as SeedCompany;
  const page = (url: string, final = url) => ({ boards: [], careers_page: { url, final_url: final } });
  const board = { boards: [{ platform: 'ashby', token: 'x' }], careers_page: null };
  assert.equal(exclusionReason(co('a', 'hybrid'), board), REASONS.hybrid);
  assert.equal(exclusionReason(co('b'), { boards: [], careers_page: null }), REASONS.no_careers_page);
  assert.equal(exclusionReason(co('c'), page('https://c.com/jobs', 'https://c.com/')), REASONS.no_careers_page);
  assert.equal(exclusionReason(co('d'), page('https://d.com/careers')), null);
  assert.equal(exclusionReason(co('e'), board), null);
  assert.equal(exclusionReason(co('f'), undefined), null, 'not checked yet: keep');
  assert.equal(exclusionReason(co('h', 'fully_remote', { careers: { careers_url: 'https://h.com/jobs' } }), { boards: [], careers_page: null, errors: ['page https://h.com/jobs: HTTP 403 for https://h.com/jobs'] }), null, 'blocked is not proof');
  assert.equal(exclusionReason(co('i', 'fully_remote', { careers: { careers_url: 'https://i.com/jobs' } }), { boards: [], careers_page: null, errors: ['page https://i.com/jobs: HTTP 404 for https://i.com/jobs'] }), REASONS.no_careers_page);
  assert.equal(exclusionReason(co('g', 'hybrid', { added_by_owner: '2026-01-01' }), board), null, 'the owner added it on purpose');
  assert.equal(exclusionReason(co('nettl'), board, { nettl: 'No HTTPS' }), 'No HTTPS');
  assert.equal(exclusionReason(co('constructor'), board, {}), null, 'ids are not object keys like constructor');
  assert.deepEqual(Object.keys(exclusions([co('a', 'hybrid'), co('e')], { a: board, e: board })), ['a']);
  const out = exclusions([co('constructor'), co('a', 'hybrid')], { a: board });
  assert.deepEqual([out.constructor, out.toString, out.a], [undefined, undefined, REASONS.hybrid], 'a lookup by id finds only ids (#389)');
});

test('the culture link prefers a culture page over an about page (#66)', () => {
  const html = `<a href="/about">About us</a><a href="/blog">Blog</a><a href="/culture">Our culture</a><a href="https://other.com/values">Values</a>`;
  assert.equal(cultureLink(html, 'https://www.ex.com/'), 'https://www.ex.com/culture');
  assert.equal(cultureLink('<a href="/company/about-us">About</a>', 'https://ex.com/'), 'https://ex.com/company/about-us');
  assert.equal(cultureLink('<a href="/pricing">Pricing</a>', 'https://ex.com/'), null);
});

test('feeds are found and parsed, RSS and Atom (#67)', () => {
  const head = '<link rel="alternate" type="application/rss+xml" href="/blog/rss.xml"><link rel="alternate" type="application/rss+xml" href="/comments/feed">';
  assert.deepEqual(announcedFeeds(head, 'https://ex.com/'), ['https://ex.com/blog/rss.xml']);
  assert.deepEqual(newsPages('<a href="/changelog">Changelog</a><a href="/pricing">Pricing</a>', 'https://ex.com/'), ['https://ex.com/changelog']);
  const rss = `<?xml version="1.0"?><rss><channel><title>Blog</title>
    <item><title><![CDATA[Released v5.0 &amp; more]]></title><link>https://ex.com/blog/v5</link><pubDate>Mon, 14 Dec 2026 10:00:00 GMT</pubDate></item>
    <item><title>No link</title></item></channel></rss>`;
  assert.deepEqual(parseFeed(rss, 'https://ex.com/feed'), [{ title: 'Released v5.0 & more', url: 'https://ex.com/blog/v5', published: '2026-12-14' }]);
  const atom = `<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Hello</title><link rel="alternate" href="/posts/hello"/><updated>2026-11-02T00:00:00Z</updated></entry></feed>`;
  assert.deepEqual(parseFeed(atom, 'https://ex.com/atom.xml'), [{ title: 'Hello', url: 'https://ex.com/posts/hello', published: '2026-11-02' }]);
  assert.equal(parseFeed('<html><body>not a feed</body></html>', 'https://ex.com/'), null);
  assert.ok(websiteVariants('https://www.ex.com/').includes('http://ex.com'));
});

test('role categories go beyond engineering, and a role can be in several (#62)', () => {
  const cats = (t: string, d?: string[]) => categoriesOf(t, d).map((i) => CATEGORIES[i].key);
  assert.deepEqual(cats('Senior Backend Engineer'), ['swe']);
  assert.ok(cats('Technical Support Engineer').includes('tsup'));
  assert.ok(!cats('Technical Support Engineer').includes('swe'), 'a support engineer is not a software engineer');
  assert.ok(cats('Sales Engineer').includes('se') && !cats('Sales Engineer').includes('swe'));
  assert.ok(cats('Customer Success Manager').includes('csm'));
  assert.ok(cats('Executive Assistant to the CEO').includes('ea'));
  assert.ok(cats('Senior Developer Advocate').includes('devadv'));
  assert.ok(cats('AI Data Annotator').includes('annot'));
  assert.deepEqual(cats('Specialist', ['Trust & Safety']), ['tns'], 'the department is the fallback');
  assert.equal(CATEGORIES.length, 65);
  const P = { ...DEFAULT_PROFILE, categories: ['csup'] };
  assert.equal(passesCodeFilter({ title: 'Customer Support Specialist', location: 'Remote' }, P), true);
  assert.equal(passesCodeFilter({ title: 'Backend Engineer', location: 'Remote' }, P), false);
  assert.equal(passesCodeFilter({ title: 'Backend Engineer', location: 'Remote' }, DEFAULT_PROFILE), true, 'no categories: every kind of role');
});

test('the US-citizen research leaves out rejected and not-remote employers, and nothing else', () => {
  const board = { boards: [{ platform: 'ashby', token: 'x' }], careers_page: null };
  const co = (status: string, remote_scope: string, extra = {}) => ({ id: 'r', remote_model: { value: null }, us_citizen_research: { status, remote_scope }, ...extra }) as SeedCompany;
  assert.equal(exclusionReason(co('Rejected', 'Rejected'), board), REASONS.rejected);
  assert.equal(exclusionReason(co('Verified', 'Not remote'), board), REASONS.not_remote);
  assert.equal(exclusionReason(co('Unconfirmed', 'Not remote'), board), null, 'unsettled is not an answer');
  assert.equal(exclusionReason(co('Verified', 'Country-restricted'), board), null, 'shown as Regional, not hidden');
  assert.equal(exclusionReason(co('Verified', 'Worldwide remote'), board), null);
  assert.equal(exclusionReason(co('Rejected', 'Rejected', { added_by_owner: '2026-01-01' }), board), null, 'the owner added it on purpose');
});

test('US citizens abroad: Verified, accepted Yes and living abroad Yes only; Unknown is unanswered', async () => {
  const { usCitizen } = await import('../src/api.ts');
  const r = (status: string, accepted: string, abroad: string) => ({ status, remote_scope: 'Worldwide remote', us_citizens_accepted: accepted, us_citizen_abroad_ok: abroad, checked_on: '2026-12-17' });
  assert.equal(usCitizen(r('Verified', 'Yes', 'Yes'))!.abroad, true);
  assert.equal(usCitizen(r('Unconfirmed', 'Yes', 'Yes'))!.abroad, false);
  assert.equal(usCitizen(r('Verified', 'Yes', 'Unknown'))!.abroad, false);
  assert.equal(usCitizen(r('Verified', 'Yes', 'Unknown'))!.livingAbroad, 'Unknown', 'kept as unknown, not turned into no');
  assert.equal(usCitizen(r('Verified', 'Conditional', 'Yes'))!.abroad, false);
  assert.equal(usCitizen(r('Rejected', 'Yes', 'Yes')), null);
  assert.equal(usCitizen(undefined), null);
});
