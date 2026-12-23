import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ISSUE, REPRO, TEST_FILE, makeCrew, makeZoo, stubTirion, writesRepro } from './helpers.mjs';

const CASE_KEYS = ['issue', 'title', 'hypotheses', 'repro_test', 'runs', 'failures', 'verdict', 'confidence', 'timeline', 'fix_pr', 'gate', 'status'];

test('a bug that fails every time is confirmed 5/5', async () => {
  const crew = makeCrew(makeZoo(), stubTirion(writesRepro));
  const result = await crew.investigate(ISSUE);
  assert.equal(result.verdict, 'confirmed', result.error);
  const file = crew.caseFile();
  assert.deepEqual(Object.keys(file), CASE_KEYS);
  assert.deepEqual([file.runs, file.failures, file.hypotheses.length], [5, 5, 2]);
  assert.deepEqual(crew.eventNames(), ['issue_received', 'memory_recalled', 'hypotheses_ready', 'repro_test_written', 'repro_confirmed']);
  const line = JSON.parse(fs.readFileSync(crew.events.file, 'utf8').split('\n')[0]);
  assert.deepEqual(Object.keys(line), ['ts', 'run_id', 'agent', 'issue', 'event', 'attempt', 'duration_s', 'detail', 'link']);
  assert.match(line.ts, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\+05:30$/);
  assert.equal(crew.github.comments.length, 0);
});

test('a report the code does not support is unverified, and details are asked for once', async () => {
  const tirion = stubTirion({ ...writesRepro, files: { [TEST_FILE]: REPRO.replace('[]) == 0', '[2]) == 2') } });
  const crew = makeCrew(makeZoo(), tirion);
  assert.equal((await crew.investigate(ISSUE)).verdict, 'unverified');
  const again = await crew.investigate(ISSUE);
  assert.equal(again.resumed, true);
  assert.equal(crew.github.comments.length, 1);
  assert.equal(tirion.calls.length, 1);
  assert.equal((await crew.fix(ISSUE)).ok, false);
});

test('a bug that fails in some runs is intermittent', async () => {
  const counter = 'import pathlib\n\n\ndef test_sometimes():\n    f = pathlib.Path(__file__).with_name("n.txt")\n    n = int(f.read_text()) if f.exists() else 0\n    f.write_text(str(n + 1))\n    assert n % 2 == 0\n';
  const crew = makeCrew(makeZoo(), stubTirion({ ...writesRepro, files: { [TEST_FILE]: counter } }));
  const result = await crew.investigate(ISSUE);
  assert.equal(result.verdict, 'intermittent');
  assert.equal(result.caseFile.failures, 2);
});

test('a test that is itself broken is never counted as a reproduction', async () => {
  const broken = { ...writesRepro, files: { [TEST_FILE]: 'def test_x():\n    assert averag([]) == 0\n' } };
  const tirion = stubTirion(broken, writesRepro);
  const crew = makeCrew(makeZoo(), tirion);
  assert.equal((await crew.investigate(ISSUE)).verdict, 'confirmed');
  assert.match(tirion.calls[1].prompt, /NameError/);

  const failing = makeCrew(makeZoo(), stubTirion(broken, broken));
  const result = await failing.investigate(ISSUE);
  assert.deepEqual([result.ok, result.needsHuman, result.retryable], [false, true, false]);
  assert.equal(failing.eventNames().at(-1), 'error');
});

test('edits outside the repro test are undone before the test runs', async () => {
  const crew = makeCrew(makeZoo(), stubTirion({ ...writesRepro, files: { ...writesRepro.files, 'shop.py': 'def average(values):\n    return 0\n' } }));
  assert.equal((await crew.investigate(ISSUE)).verdict, 'confirmed');
});

test('a Tirion failure is an error, not a verdict', async () => {
  const crew = makeCrew(makeZoo(), stubTirion({ ok: false, unavailable: true, error: 'quota' }));
  const result = await crew.investigate(ISSUE);
  assert.equal(result.ok, false);
  assert.equal(crew.github.comments.length, 0);
});
