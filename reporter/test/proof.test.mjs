// The line of a bug must never claim a step that the log does not have.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildModel } from '../lib/model.mjs';
import { journey, renderBoard, renderProof } from '../lib/proof.mjs';
import { caseOf, event, input, night } from './fixtures.mjs';

const way = (events, cases) => journey(buildModel(input(events, cases)).issues[0]);
const done = (result) => result.stations.map((s) => s.done);

test('a merged bug reaches the end, and a refused fix shows a loop', () => {
  const start = [event('17:00', 'issue_received', 1), event('17:02', 'repro_confirmed', 1), event('17:04', 'fix_done', 1)];
  const smooth = way([...start, event('17:06', 'gate_passed', 1), event('17:07', 'merged', 1)]);
  assert.deepEqual([done(smooth), smooth.end, smooth.sentBack], [[true, true, true, true, true], 4, false]);
  const bumpy = way([...start, event('17:06', 'gate_failed', 1), event('17:07', 'retried', 1), event('17:09', 'gate_passed', 1), event('17:10', 'merged', 1)]);
  assert.deepEqual([bumpy.end, bumpy.sentBack], [4, true]);
});

test('a bug stops where its log stops', () => {
  const received = event('17:00', 'issue_received', 1);
  const proven = event('17:02', 'repro_confirmed', 1);
  assert.equal(way([received, event('17:01', 'error', 1)]).end, 0.5);
  assert.deepEqual(done(way([received, event('17:02', 'repro_unverified', 1)])), [true, false, false, false, false]);
  assert.equal(way([received, proven, event('17:03', 'fix_started', 1)]).end, 1.5);
  const refused = way([received, proven, event('17:04', 'fix_done', 1), event('17:05', 'gate_failed', 1), event('17:07', 'gate_failed', 1), event('17:08', 'needs_human', 1)]);
  assert.deepEqual([done(refused), refused.end, refused.sentBack], [[true, true, true, false, false], 3, true]);
});

test('a missing step stays empty, and a case file cannot fill it', () => {
  const gap = way([event('17:00', 'issue_received', 1), event('17:07', 'merged', 1)]);
  assert.deepEqual([done(gap), gap.end], [[true, false, false, false, true], 4]);
  const claimed = way([event('17:00', 'issue_received', 1)], [caseOf(1, { status: 'merged', gate: 'passed' })]);
  assert.deepEqual([done(claimed), claimed.end], [[true, false, false, false, false], 0.5]);
});

test('the board has one line for each bug, in words too, and none for an empty night', () => {
  const model = buildModel(input(night, [caseOf(1, { title: '<img src=x>' })]));
  const board = String(renderBoard(model));
  assert.equal(board.match(/href="#case-\d+"/g).length, 5);
  assert.doesNotMatch(board, /<img/);
  assert.match(String(renderProof(model.issues[0])), /Reported at 5:00 PM\. .*Sent back by Sonar once\. Result: Merged\./s);
  assert.equal(String(renderBoard(buildModel(input([])))), '');
});
