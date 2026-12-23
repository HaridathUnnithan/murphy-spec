import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanLink, cleanText, clock, duration, html, longDate, plural, raw } from '../lib/clean.mjs';

const NIGHT = Date.parse('2026-12-23T22:14:05+05:30');

test('html escapes values, joins lists and skips nothing-values', () => {
  const bad = `<b>&"'`;
  assert.equal(String(html`<p title="${bad}">${bad}</p>`), '<p title="&lt;b&gt;&amp;&quot;&#39;">&lt;b&gt;&amp;&quot;&#39;</p>');
  assert.equal(String(html`<ul>${['a', '<'].map((x) => html`<li>${x}</li>`)}</ul>`), '<ul><li>a</li><li>&lt;</li></ul>');
  assert.equal(String(html`[${null}${undefined}${false}${0}]`), '[0]');
  assert.equal(String(html`${raw('<i>')}`), '<i>');
  assert.equal(String(html`${{ text: '<i>', toString: () => '<i>' }}`), '&lt;i&gt;', 'a lookalike object is not safe');
});

test('cleanText removes tricks, keeps Malayalam and cuts long text', () => {
  assert.equal(cleanText(null), '');
  assert.equal(cleanText(12), '12');
  assert.equal(cleanText(' \u202Eabc\u0000\u2066 '), 'abc');
  assert.equal(cleanText('ന്\u200D മീര\u200C'), 'ന്\u200D മീര\u200C');
  assert.equal(cleanText('abcdef', 4), 'abc…');
});

test('cleanText hides tokens and home folders', () => {
  const token = `ghp_${'a1B2'.repeat(9)}`;
  assert.equal(cleanText(`key ${token} end`), 'key [hidden] end');
  assert.doesNotMatch(cleanText(`https://x:${token}@github.com/a`), /ghp_|x:/);
  assert.equal(cleanText('C:\\Users\\Someone\\zoo\\cart.py'), '~\\zoo\\cart.py');
});

test('cleanLink allows only plain https', () => {
  assert.equal(cleanLink('https://github.com/a/b/pull/1'), 'https://github.com/a/b/pull/1');
  for (const link of ['javascript:alert(1)', 'http://a.example/', 'https://u:p@a.example/', 'data:text/html,x', 'nope', '', null, 7]) {
    assert.equal(cleanLink(link), '', String(link));
  }
});

test('times and counts read naturally, in IST', () => {
  assert.equal(clock(NIGHT), '10:14 PM');
  assert.equal(clock(null), 'unknown time');
  assert.match(longDate(NIGHT), /^Wednesday,? 23 December 2026$/);
  assert.equal(duration(8 * 60000), '8 minutes');
  assert.equal(duration(65 * 60000), '1 hour 5 minutes');
  assert.equal(duration(120 * 60000), '2 hours');
  assert.equal(duration(9000), 'under a minute');
  assert.equal(plural(1, 'fix', 'fixes'), '1 fix');
  assert.equal(plural(0, 'issue'), '0 issues');
});
