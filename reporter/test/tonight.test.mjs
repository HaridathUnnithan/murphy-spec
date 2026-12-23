// Things that are likely on a night with few model requests: quota errors, unfinished bugs, a stopped crew.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { adviceFor, buildModel } from '../lib/model.mjs';
import { renderPage } from '../lib/page.mjs';
import { briefing, headline } from '../lib/text.mjs';
import { caseOf, event, input } from './fixtures.mjs';

const QUOTA = 'Tirion failed: 429 quota exceeded';

function section(events, id, cases = []) {
  const page = renderPage(buildModel(input(events, cases)), { css: '', script: '', fonts: [] });
  const start = page.indexOf(`<section id="${id}"`);
  return page.slice(start, page.indexOf('</section>', start)).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
}

const refused = [
  event('19:50', 'issue_received', 4, { detail: 'name shows wrong on invoice: it prints question marks' }),
  event('19:51', 'error', 4, { detail: QUOTA }),
  event('20:06', 'error', 4, { detail: QUOTA }),
  event('20:20', 'idle_check'),
  event('20:35', 'idle_check'),
  event('20:50', 'idle_check'),
  event('21:05', 'error', 4, { detail: QUOTA }),
  event('21:20', 'idle_check'),
];

test('fix 1: an issue without a case file gets its title from the log', () => {
  assert.equal(buildModel(input(refused)).issues[0].title, 'name shows wrong on invoice');
  assert.equal(buildModel(input([event('17:00', 'issue_received', 1, { detail: 'just text' })])).issues[0].title, 'just text');
  assert.ok(buildModel(input([event('17:00', 'issue_received', 1, { detail: 'long '.repeat(90) })])).issues[0].title.length <= 81);
  assert.equal(buildModel(input([event('17:00', 'issue_received', 1)])).issues[0].title, 'Untitled issue');
  assert.equal(buildModel(input(refused, [caseOf(4)])).issues[0].title, 'Bug 4', 'the case file still wins');
});

test('fix 1: an unfinished issue says why it stopped', () => {
  const advice = adviceFor(buildModel(input(refused)).needsYou[0]);
  assert.match(advice, /429 quota exceeded/);
  assert.doesNotMatch(advice, /run ended/i, 'the crew went on, so the run had not ended');
  const quiet = adviceFor(buildModel(input([event('17:00', 'issue_received', 1), event('17:01', 'fix_started', 1)])).needsYou[0]);
  assert.match(quiet, /Fix started/);
  assert.doesNotMatch(quiet, /run ended/i);
});

test('fix 1: the same error three times is one line that says so', () => {
  const errors = buildModel(input(refused)).problems.filter((p) => p.kind === 'error');
  assert.equal(errors.length, 1);
  assert.match(errors[0].detail, /429 quota exceeded.*3 times.*9:05 PM/);
  const different = [event('17:00', 'error', 1, { detail: 'a' }), event('17:01', 'error', 1, { detail: 'b' }), event('17:02', 'error', 2, { detail: 'a' })];
  assert.equal(buildModel(input(different)).problems.filter((p) => p.kind === 'error').length, 3);
});

test('fix 2: a log without issues is not called empty', () => {
  const events = [event('17:00', 'idle_check'), event('17:10', 'error', null, { detail: QUOTA })];
  const model = buildModel(input(events));
  assert.match(headline(model), /no issue/i);
  for (const text of [headline(model), briefing(model).sentences.join(' '), section(events, 'night-timeline')]) assert.doesNotMatch(text, /empty/i);
  assert.match(headline(buildModel(input([]))), /empty/i);
});

test('fix 2: silence next to a restart is still silence', () => {
  const kinds = (events) => buildModel(input(events)).problems.filter((p) => p.kind === 'silence').length;
  assert.equal(kinds([event('17:00', 'idle_check'), event('17:05', 'crashed'), event('17:10', 'resumed'), event('19:00', 'idle_check')]), 1, 'after the restart');
  assert.equal(kinds([event('17:00', 'idle_check'), event('18:00', 'crashed'), event('18:05', 'resumed')]), 1, 'before the crash');
  assert.equal(kinds([event('17:00', 'idle_check'), event('17:05', 'crashed'), event('18:30', 'resumed')]), 0, 'a known outage is not listed twice');
  assert.equal(kinds([event('17:00', 'idle_check'), event('18:30', 'resumed')]), 0, 'the same for a pulled plug');
});

test('fix 2: the page says when the log ends and does not claim that all went through', () => {
  const text = section([event('17:00', 'issue_received', 1), event('17:05', 'fix_started', 1)], 'crash-resume');
  assert.match(text, /last (?:line|event)[^.]*5:05 PM/i);
  assert.doesNotMatch(text, /ran through/i);
  assert.match(text, /no restart/i);
});

test('fix 3: the log table does not break words, and the first-try card says what it counts', () => {
  const css = readFileSync(new URL('../assets/report.css', import.meta.url), 'utf8');
  assert.match(css, /(?:^|[\s,}])table\s*\{[^}]*overflow-wrap:\s*(?:normal|break-word)/);
  assert.match(css, /(?:^|[\s,}])table\s*\{[^}]*min-width:/);
  assert.doesNotMatch(css, /@media[^{]*\{\s*table\s*\{\s*min-width/, 'phones need the minimum width too');
  assert.match(section([event('17:00', 'gate_passed', 1)], 'stats'), /passed first try/i);
});

test('fix 4: the page shows which lessons were recalled, without claiming more', () => {
  const lesson = 'python:S5754: catch a specific exception';
  const text = section([
    event('17:00', 'memory_recalled', 1, { detail: '0 lessons' }),
    event('17:40', 'memory_recalled', 2, { detail: `1 lesson: ${lesson}` }),
    event('17:50', 'gate_passed', 2),
  ], 'what-the-crew-learned');
  assert.match(text, /recalled/i);
  assert.match(text, /#2\b[^#]*python:S5754/);
  assert.doesNotMatch(text, /0 lessons|because of|thanks to/i);
  assert.match(text, /no proof/i, 'said even when there is no before and after');
});
