// What a page or a feed says, read without a parser: named characters (#488), and time that grows with the page and not
// with its square, whatever is in it (#489).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeEntities, elements, htmlToText, jobsLinks, stripTags } from '../src/text.ts';
import { extractPageRoles } from '../src/pageroles.ts';
import { announcedFeeds, cultureLink, newsPages, parseFeed } from '../src/enrich.ts';
import { salaryOf } from '../../web/facts.ts';

test('accented letters and currencies written by name are read, so a salary in pounds is a salary (#488)', () => {
  assert.equal(htmlToText('M&uuml;nchen &pound;60,000 &euro;80k &eacute;'), 'München £60,000 €80k é');
  assert.equal(decodeEntities('&Uuml;ber &Eacute;cole &szlig; &yen;5 50&cent; &frac12; M&sup2; &OElig;uvre'), 'Über École ß ¥5 50¢ ½ M² Œuvre');
  assert.equal(decodeEntities('&AMP; &Nbsp;| &hellip; soft&shy;ware'), '&  | … software');
  assert.equal(decodeEntities('&nosuch; &constructor; &toString; R&D; &amp;pound;'), '&nosuch; &constructor; &toString; R&D; &pound;', 'what is not a name stays, and nothing is read twice');
  const pay = salaryOf(htmlToText('<p>Salary: &pound;60,000 - &pound;70,000 per year</p>'));
  assert.deepEqual([pay?.min, pay?.max, pay?.cur], [60000, 70000, 'GBP']);
  assert.equal(extractPageRoles('<h2>Ing&eacute;nieur logiciel</h2><a href="/a">Apply</a>', 'https://a.test/careers').roles?.[0].title, 'Ingénieur logiciel');
});

test('tags, scripts and comments are taken out as before', () => {
  assert.equal(htmlToText('<p>One</p><SCRIPT>if (a < b) x()</Script>two<br>three <!-- <p>no</p> --><b class="x">four</b>'), 'One\ntwo\nthree four');
  assert.equal(htmlToText('<style>p{}</style><!-- a --><!-- b -->x<svg><path></svg>y'), 'x y');
  assert.equal(htmlToText('<> and 5 < 6 stay, as does a comment that never ends <!-- here'), '<> and 5 < 6 stay, as does a comment that never ends <!-- here');
  assert.equal(htmlToText('İİİ<Script>x</sCRIPT>after'), 'İİİ after', 'a letter that grows in small print does not move the cut');
  assert.equal(stripTags('a<b>c</b> d<'), 'a c  d<');
  assert.deepEqual([...elements('<a name="top"><h2>In it</h2></a><a href="/x"><h2>Not</h2></a>', 'a|h2', (n, at) => n !== 'a' || at.includes('href'))].map((e) => [e.name, e.inner]), [['h2', 'In it'], ['a', '<h2>Not</h2>']]);
});

test('a page of tags that never close takes a moment, not hours (#489)', () => {
  const size = 400_000, of = (s: string) => s.repeat(Math.ceil(size / s.length)), base = 'https://a.test/careers';
  const pages: Record<string, string> = {
    '<': of('<'), '<!--': of('<!--'), '<!-- with a >': of('<!-- >'), '<script': of('<script'), '<script>': of('<script>'), 'every kind of block': of('<script><style><svg>'),
    '<a ': of('<a '), '<a href': `${of('<a href="/x" ')}>`, '<a> then one </a>': `${of('<a>')}</a>`, '<h2>': of('<h2>'), 'links that never close': of('<a href="/jobs/engineer-one">'),
    'JSON-LD that never closes': of('<script type="application/ld+json">'), '<link': of('<link '), '<link rel': `<rss><item>${of('<link rel="alternate" ')}></item></rss>`,
    '<item>': `<rss>${of('<item>')}`, '<title> in an item': `<rss><item>${of('<title>')}</item></rss>`, 'spaces': of(' '), 'href=': `<a ${of('href=')}>x</a>`, 'we don’t': of('we don’t currently '),
  };
  for (const [what, page] of Object.entries(pages)) {
    const at = performance.now();
    htmlToText(page); jobsLinks(page, base); extractPageRoles(page, base);
    cultureLink(page, base); announcedFeeds(page, base); newsPages(page, base); parseFeed(page, base);
    const ms = performance.now() - at;
    // It takes some tens of milliseconds. Before, "<" alone took a minute.
    assert.ok(ms < 4000, `${what}: ${Math.round(ms)} ms for ${size / 1000} KB`);
  }
});
