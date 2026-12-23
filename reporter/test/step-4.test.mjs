import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildModel } from '../lib/model.mjs';
import { briefing, chatSummary, headline } from '../lib/text.mjs';
import { caseOf, event, input, night } from './fixtures.mjs';

const words = (model) => briefing(model).sentences.join(' ').split(/\s+/).length;

test('the headline states the three main numbers', () => {
  assert.equal(headline(buildModel(input(night))), '5 issues came in, 2 fixes merged, and 3 need you.');
  assert.equal(headline(buildModel(input([event('17:00', 'issue_received', 1), event('17:01', 'merged', 1)]))), '1 issue came in, 1 fix merged, and nothing is waiting for you.');
  assert.match(headline(buildModel(input([]))), /empty/i);
});

test('the briefing fits in a minute and mentions what happened', () => {
  const model = buildModel(input(night, [caseOf(4, { title: 'Export is messy' })]));
  const { sentences, seconds } = briefing(model);
  assert.match(sentences[0], /^Good morning/);
  assert.match(sentences.join(' '), /5:14 PM.*Export is messy/s);
  assert.ok(seconds > 0 && seconds <= 60);
  const busy = Array.from({ length: 80 }, (_, i) => event('17:00', 'needs_human', i + 1));
  assert.ok(words(buildModel(input(busy, busy.map((e) => caseOf(e.issue, { title: 'very long title '.repeat(12) }))))) <= 150);
  assert.ok(words(buildModel(input([]))) >= 5);
});

test('a calm night does not mention crashes, gates or lessons', () => {
  const text = briefing(buildModel(input([event('17:00', 'issue_received', 1), event('17:05', 'merged', 1)]))).sentences.join(' ');
  assert.doesNotMatch(text, /crash|went down|gate|lesson/i);
});

test('the summary lists results, pings nobody and stays under the limit', () => {
  const title = '@everyone <!channel> hi';
  const text = chatSummary(buildModel(input(night, [caseOf(1, { title }), caseOf(4, { title })])));
  assert.match(text, /#1\b.*https:\/\/github\.com\/t\/z\/pull\/9/);
  assert.match(text, /#4\b.*Too complex/);
  assert.doesNotMatch(text, /@everyone|<!channel>/);
  const busy = Array.from({ length: 80 }, (_, i) => event('17:00', 'needs_human', i + 1, { detail: 'word '.repeat(90) }));
  const long = chatSummary(buildModel(input(busy)));
  assert.ok(long.length <= 2000);
  assert.match(long, /\d+ more/);
});

test('sample data says so first', () => {
  const model = buildModel(input(night, [], { sample: true }));
  assert.match(briefing(model).sentences[1], /sample data/i);
  assert.match(chatSummary(model), /^SAMPLE DATA/);
  assert.doesNotMatch(chatSummary(buildModel(input(night))), /sample/i);
});
