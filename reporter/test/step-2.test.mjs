import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseEvents, readCases, readEvents } from '../lib/read.mjs';

const REAL = { runId: 'night', sample: false };
const line = (time, event, extra = {}) => JSON.stringify({ ts: `2026-12-23T${time}:00+05:30`, run_id: 'night', agent: 'surgeon', issue: 1, event, attempt: 1, detail: '', link: '', ...extra });
const names = (result) => result.events.map((e) => e.event);

test('reads a good line into the shared shape', () => {
  const { events, notes } = parseEvents(line('17:00', 'merged', { issue: '12', detail: 'ok', link: 'https://a.example/1' }), REAL);
  assert.deepEqual({ ...events[0] }, { time: Date.parse('2026-12-23T17:00:00+05:30'), runId: 'night', agent: 'surgeon', issue: 12, event: 'merged', attempt: 1, detail: 'ok', link: 'https://a.example/1' });
  assert.deepEqual(notes, []);
});

test('keeps the good part of a glued line and counts each damaged line once', () => {
  const text = [line('17:00', 'issue_received'), `{"ts":"2026-12-23T17:0${line('17:05', 'merged')}`, 'junk', 'null'].join('\r\n');
  const result = parseEvents(`\uFEFF${text}\u0000`, REAL);
  assert.deepEqual(names(result), ['issue_received', 'merged']);
  assert.match(result.notes.join(' '), /\b3\b/);
});

test('sorts by time and leaves an event without a time where it was', () => {
  const text = [line('17:10', 'merged'), line('17:00', 'issue_received'), line('17:00', 'error', { ts: 'soon' })].join('\n');
  assert.deepEqual(names(parseEvents(text, REAL)), ['issue_received', 'error', 'merged']);
  assert.equal(parseEvents(line('17:00', 'error', { ts: 'soon' }), REAL).events[0].time, null);
  assert.equal(parseEvents(line('17:00', 'error', { ts: '2026-12-23T17:00:00' }), REAL).events[0].time, Date.parse('2026-12-23T17:00:00+05:30'));
});

test('leaves out copies, other runs and sample lines', () => {
  const text = [line('17:00', 'merged'), line('17:00', 'merged'), line('17:01', 'error', { run_id: 'smoke' }), line('17:02', 'retried', { run_id: 'sample-night' })].join('\n');
  const result = parseEvents(text, REAL);
  assert.deepEqual(names(result), ['merged']);
  assert.match(result.notes.join(' '), /sample/i);
  assert.equal(parseEvents(line('17:02', 'retried', { run_id: 'sample-night' }), { runId: 'sample-night', sample: true }).events.length, 1);
});

test('reads files, case files and their problems', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'read-'));
  try {
    writeFileSync(path.join(dir, 'events.jsonl'), `${line('17:00', 'merged')}\n`);
    writeFileSync(path.join(dir, 'issue-1.json'), JSON.stringify({ issue: 1, title: 'Coupon', hypotheses: ['a'], repro_test: 't.py', runs: 5, failures: 5, verdict: 'confirmed', confidence: 0.9, timeline: [{ step: 2, what: 'b' }, { step: 1, what: 'a', evidence: 'x' }], fix_pr: 'javascript:1', gate: 'passed', status: 'merged' }));
    writeFileSync(path.join(dir, 'issue-2.json'), '{"issue":2,');
    writeFileSync(path.join(dir, 'issue-3.json'), JSON.stringify({ issue: 3, title: '[SAMPLE] x' }));
    writeFileSync(path.join(dir, 'issue-4.json'), JSON.stringify({ issue: 4, hypotheses: 'x', runs: 2, failures: 9, timeline: null }));
    assert.equal((await readEvents(path.join(dir, 'events.jsonl'), REAL)).events.length, 1);
    const { cases, notes } = await readCases(dir, { sample: false });
    assert.deepEqual([...cases.keys()], [1, 4]);
    assert.deepEqual(cases.get(1).timeline.map((s) => ({ ...s })), [{ what: 'a', evidence: 'x' }, { what: 'b', evidence: '' }]);
    assert.equal(cases.get(1).fixPr, '');
    assert.deepEqual([cases.get(4).runs, cases.get(4).failures, cases.get(4).hypotheses, cases.get(4).title], [null, null, [], '']);
    assert.match(notes.join(' '), /issue-2\.json/);
    assert.match(notes.join(' '), /sample/i);
    const missing = await readCases(path.join(dir, 'nowhere'), { sample: false });
    assert.equal(missing.cases.size, 0);
    assert.equal(missing.notes.length, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
