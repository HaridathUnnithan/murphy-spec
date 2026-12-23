import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adviceFor, buildModel, eventLabel } from '../lib/model.mjs';
import { at, caseOf, event, input, night } from './fixtures.mjs';

const numbers = (issues) => issues.map((i) => i.number);

test('works out outcomes, proof, gates and lessons', () => {
  const model = buildModel(input(night, [caseOf(1)]));
  assert.deepEqual(numbers(model.issues), [1, 2, 3, 4, 5]);
  assert.deepEqual(model.issues.map((i) => i.outcome), ['merged', 'merged', 'unverified', 'needs_human', 'unfinished']);
  assert.deepEqual([numbers(model.proven), numbers(model.merged), numbers(model.needsYou)], [[1, 2], [1, 2], [4, 3, 5]]);
  assert.deepEqual([model.gates.all, model.gates.before, model.gates.after].map((g) => ({ ...g })), [{ passed: 1, total: 2 }, { passed: 0, total: 1 }, { passed: 1, total: 1 }]);
  assert.deepEqual(model.lessons.map((l) => l.text), ['No bare except.']);
  assert.deepEqual([model.start, model.end], [at('17:00'), at('17:29')]);
});

test('an issue carries what the page needs', () => {
  const [one, two] = buildModel(input(night, [caseOf(1)])).issues;
  assert.deepEqual([one.title, one.report, one.pr, one.link, one.gate, one.verdict], ['Bug 1', 'coupon wrong', 'https://github.com/t/z/pull/9', 'https://github.com/t/z/issues/1', 'passed', 'confirmed']);
  assert.deepEqual([two.runs, two.failures, two.hypotheses], [5, 2, []], 'counts come from the log when there is no case file');
  assert.ok(two.title);
});

test('an outage without a crash line starts at the last event', () => {
  const [outage] = buildModel(input(night)).outages;
  assert.deepEqual([outage.start, outage.end, outage.length, outage.logged], [at('17:14'), at('17:20'), 6 * 60000, false]);
  assert.deepEqual(outage.inFlight.map((i) => [i.number, i.outcome]), [[2, 'merged']]);
});

test('a crash that never restarted stays open', () => {
  const [outage] = buildModel(input([event('17:00', 'issue_received', 1), event('17:01', 'crashed', null, { detail: 'Power cut' })])).outages;
  assert.deepEqual([outage.start, outage.end, outage.logged, outage.detail], [at('17:01'), null, true, 'Power cut']);
});

test('problems are complete, in time order, and never invented', () => {
  const model = buildModel(input([event('17:00', 'error', 1, { detail: 'boom' }), event('17:45', 'gate_failed', 1), event('17:46', 'merged', 1)]));
  assert.equal(model.problems.length, 3, 'error, silence, failed gate');
  assert.match(model.problems.map((p) => p.detail).join(' '), /boom.*5:00 PM.*5:45 PM/s);
  assert.deepEqual(buildModel(input([event('17:00', 'issue_received', 1), event('17:05', 'merged', 1)])).problems, []);
});

test('repeated one-time steps are reported', () => {
  const pr = (n) => ({ link: `https://github.com/t/z/pull/${n}` });
  const model = buildModel(input([event('17:00', 'pr_opened', 1, pr(5)), event('17:01', 'pr_opened', 1, pr(5)), event('17:02', 'pr_opened', 1, pr(6)), event('17:03', 'merged', 2), event('17:04', 'merged', 2)]));
  assert.equal(model.repeats.length, 2);
  assert.match(model.repeats.join(' '), /#1 has 2 different pull requests/);
});

test('case files cannot overrule the log or add issues', () => {
  const model = buildModel(input([event('17:00', 'issue_received', 1)], [caseOf(1, { status: 'merged', gate: 'passed' }), caseOf(77)], { notes: ['earlier'] }));
  assert.equal(model.issues[0].outcome, 'unfinished');
  assert.deepEqual(numbers(model.issues), [1]);
  assert.equal(model.notes[0], 'earlier');
  assert.match(model.notes.join(' '), /#1\b.*merged.*#77\b/s);
});

test('an empty log and events without times are fine', () => {
  const empty = buildModel(input([]));
  assert.deepEqual([empty.issues, empty.start, empty.end, empty.outages, empty.gates.before], [[], null, null, [], null]);
  assert.equal(buildModel(input([event(null, 'issue_received', 1)])).issues[0].start, null);
});

test('labels and advice are readable', () => {
  assert.equal(eventLabel('coffee_break').toLowerCase(), 'coffee break');
  assert.doesNotMatch(eventLabel('gate_failed'), /_/);
  const advice = buildModel(input(night)).needsYou.map(adviceFor);
  assert.match(advice[0], /Too complex/);
  assert.ok(advice.every((a) => a.length > 20 || a === 'Too complex'));
});
