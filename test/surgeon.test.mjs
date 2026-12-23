import test from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/crew/config.mjs';
import { FIXED, ISSUE, REPRO, TEST_FILE, givesTimeline, makeCrew, makeZoo, stubTirion, writesFix, writesRepro } from './helpers.mjs';

const BRANCH = 'fix/issue-12';

test('a confirmed bug is explained, fixed, tested and pushed', async () => {
  const zoo = makeZoo();
  const crew = makeCrew(zoo, stubTirion(writesRepro, givesTimeline, writesFix));
  await crew.investigate(ISSUE);
  const result = await crew.fix(ISSUE);
  assert.equal(result.ok, true, result.error);
  assert.deepEqual([result.branch, result.attempt], [BRANCH, 1]);
  assert.equal(zoo.show(`${BRANCH}:shop.py`), FIXED);
  assert.equal(zoo.show(`${BRANCH}:${TEST_FILE}`), REPRO);
  assert.equal(crew.caseFile().timeline.length, 2, 'the step with invented evidence is dropped');
  assert.equal(crew.github.comments.length, 1);
  assert.deepEqual(crew.eventNames().slice(-3), ['case_posted', 'fix_started', 'fix_done']);

  const again = await crew.fix(ISSUE);
  assert.deepEqual([again.ok, again.resumed, again.commit], [true, true, result.commit]);
  assert.equal(crew.github.comments.length, 1);
});

test('SonarQube errors and memory reach the second attempt on the same branch', async () => {
  const zoo = makeZoo();
  const better = FIXED.replace('return 0\n', 'return 0  # empty input\n');
  const tirion = stubTirion(writesRepro, givesTimeline, writesFix, { files: { 'shop.py': better } });
  const crew = makeCrew(zoo, tirion, { memory: { recall: async () => ['Never use a bare except'] } });
  await crew.investigate(ISSUE);
  await crew.fix(ISSUE);
  const result = await crew.fix(ISSUE, [{ rule: 'python:S5754', message: 'Specify an exception class', component: 'o_bug-zoo:shop.py', line: 4 }]);
  assert.deepEqual([result.ok, result.attempt], [true, 2]);
  assert.match(tirion.calls[3].prompt, /python:S5754 shop\.py:4/);
  assert.match(tirion.calls[3].prompt, /Never use a bare except/);
  assert.equal(zoo.show(`${BRANCH}:shop.py`), better);
});

test('changing the tests instead of the code is refused and nothing is pushed', async () => {
  const zoo = makeZoo();
  const cheat = { files: { [TEST_FILE]: 'def test_nothing():\n    assert True\n', 'tests/test_shop.py': '' } };
  const crew = makeCrew(zoo, stubTirion(writesRepro, givesTimeline, cheat, cheat));
  await crew.investigate(ISSUE);
  const result = await crew.fix(ISSUE);
  assert.deepEqual([result.ok, result.needsHuman], [false, true]);
  assert.deepEqual(zoo.branches(), ['main']);
});

test('a silenced check is refused, and the next round can still succeed', async () => {
  const silenced = { files: { 'shop.py': FIXED.replace('return 0\n', 'return 0  # NOSONAR\n') } };
  const tirion = stubTirion(writesRepro, givesTimeline, silenced, writesFix);
  const crew = makeCrew(makeZoo(), tirion);
  await crew.investigate(ISSUE);
  assert.equal((await crew.fix(ISSUE)).ok, true);
  assert.match(tirion.calls[3].prompt, /Do not silence checks/);
});

test('a fix that breaks another test is refused', async () => {
  const zero = { files: { 'shop.py': 'def average(values):\n    return 0\n' } };
  const crew = makeCrew(makeZoo(), stubTirion(writesRepro, givesTimeline, zero, zero));
  await crew.investigate(ISSUE);
  const result = await crew.fix(ISSUE);
  assert.equal(result.needsHuman, true);
  assert.match(result.error, /full test suite fails/);
});

test('when Sonar flags the repro test, an edit is accepted only if it still catches the bug', async () => {
  const errors = [{ rule: 'python:S1481', message: 'Unused', file: TEST_FILE, line: 1 }];
  const weak = { files: { [TEST_FILE]: 'def test_nothing():\n    assert True\n' } };
  const tidy = { files: { [TEST_FILE]: `"""Repro."""\n${REPRO}` } };
  const zoo = makeZoo();
  const crew = makeCrew(zoo, stubTirion(writesRepro, givesTimeline, writesFix, weak, tidy));
  await crew.investigate(ISSUE);
  await crew.fix(ISSUE);
  assert.equal((await crew.fix(ISSUE, errors)).ok, true);
  assert.match(zoo.show(`${BRANCH}:${TEST_FILE}`), /Repro/);
});

test('without a usable timeline from Tirion, the traceback is used', async () => {
  const crew = makeCrew(makeZoo(), stubTirion(writesRepro, { ok: false, error: 'x' }, writesFix));
  await crew.investigate(ISSUE);
  assert.equal((await crew.fix(ISSUE)).ok, true);
  assert.ok(crew.caseFile().timeline.some((step) => step.evidence === 'shop.py:3'));
});

test('Malayalam text survives in the test, the commit and the state', async () => {
  const zoo = makeZoo();
  const name = 'ഹരി';
  const repro = `${REPRO}    assert "${name}" == "\\u0d39\\u0d30\\u0d3f"\n`;
  const crew = makeCrew(zoo, stubTirion({ ...writesRepro, files: { [TEST_FILE]: repro } }, givesTimeline, writesFix));
  const issue = { ...ISSUE, title: `${name} looks wrong`, body: name };
  await crew.investigate(issue);
  assert.equal((await crew.fix(issue)).ok, true);
  assert.equal(zoo.show(`${BRANCH}:${TEST_FILE}`), repro);
  assert.match(zoo.show(BRANCH), new RegExp(name));
  assert.equal(crew.caseFile().title, issue.title);
});

test('an emptied test outside tests/repro comes back before the fix is judged', async () => {
  const zoo = makeZoo();
  const crew = makeCrew(zoo, stubTirion(writesRepro, givesTimeline, { files: { ...writesFix.files, 'tests/test_shop.py': '' } }));
  await crew.investigate(ISSUE);
  assert.equal((await crew.fix(ISSUE)).ok, true);
  assert.match(zoo.show(`${BRANCH}:tests/test_shop.py`), /test_average/);
});

test('a model quota error can be retried and never becomes needs-human', async () => {
  const zoo = makeZoo();
  const crew = makeCrew(zoo, stubTirion(writesRepro, givesTimeline, { ok: false, unavailable: true, error: '429 quota exceeded' }, writesFix));
  await crew.investigate(ISSUE);
  const first = await crew.fix(ISSUE);
  assert.deepEqual([first.ok, first.needsHuman, first.retryable], [false, false, true]);
  assert.deepEqual(zoo.branches(), ['main']);
  assert.equal((await crew.fix(ISSUE)).ok, true);
});

test('two timeouts on the same fix do become needs-human', async () => {
  const slow = { ok: false, timedOut: true, error: 'timed out' };
  const crew = makeCrew(makeZoo(), stubTirion(writesRepro, givesTimeline, slow, slow));
  await crew.investigate(ISSUE);
  assert.equal((await crew.fix(ISSUE)).needsHuman, true);
});

test('only the fix uses the stronger models', async () => {
  const tirion = stubTirion(writesRepro, givesTimeline);
  const fixer = stubTirion(writesFix);
  const crew = makeCrew(makeZoo(), tirion, { fixer });
  await crew.investigate(ISSUE);
  assert.equal((await crew.fix(ISSUE)).ok, true);
  assert.deepEqual([tirion.calls.length, fixer.calls.length], [2, 1]);

  const { config } = crew;
  assert.deepEqual(config.tirionFixModels, config.tirionModels);
  const split = loadConfig({ MURPHY_TIRION_MODEL: 'lite', MURPHY_TIRION_FIX_MODEL: 'strong, lite' });
  assert.deepEqual([split.tirionModels, split.tirionFixModels], [['lite'], ['strong', 'lite']]);
});
