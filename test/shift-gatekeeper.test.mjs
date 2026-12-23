import test from 'node:test';
import assert from 'node:assert/strict';
import { createGatekeeper } from '../src/shift/gatekeeper.mjs';
import { ISSUE, caseFile, eventNames, makeConfig, makeEvents, readEvents, stubGitHub, stubMemory, stubSonar } from './shift-helpers.mjs';

const FIXED = { branch: 'fix/issue-12', commit: 'c1' };
const PASSED = { status: 'OK', sha: 'c1' };
const FAILED = { status: 'ERROR', sha: 'c1' };

function make(sonar, options = {}) {
  const config = makeConfig();
  const world = stubGitHub(options);
  const memory = options.memory ?? stubMemory();
  const naps = [];
  const parts = { config, github: world.api, sonar, memory, events: makeEvents(config), sleep: async (ms) => { naps.push(ms); } };
  return { config, world, memory, naps, gatekeeper: createGatekeeper(parts) };
}

test('gate passed: one pull request, merged at the tested commit, success lesson stored', async () => {
  const { gatekeeper, world, config, memory } = make(stubSonar(PASSED));
  assert.deepEqual(await gatekeeper.check(ISSUE, FIXED, 1), { outcome: 'merged' });
  assert.equal(world.pulls.length, 1);
  assert.equal(world.pulls[0].base, 'main');
  assert.match(world.pulls[0].body, /Fixes #12/);
  assert.equal(world.mergedSha, 'c1');
  assert.deepEqual(eventNames(config), ['pr_opened', 'gate_passed', 'merged', 'memory_stored']);
  assert.deepEqual(caseFile(config), { fix_pr: world.pulls[0].html_url, gate: 'passed', status: 'merged' });
  assert.equal(memory.lessons.length, 1);
  const merged = readEvents(config).find((entry) => entry.event === 'merged');
  assert.deepEqual([merged.agent, merged.issue, merged.attempt, merged.link], ['gatekeeper', 12, 1, world.pulls[0].html_url]);
});

test('it asks every 15 seconds until the analysis of this commit is there', async () => {
  const old = { status: 'ERROR', sha: 'older' };
  const { gatekeeper, naps } = make(stubSonar(undefined, old, { status: 'NONE', sha: 'c1' }, new Error('offline'), PASSED));
  assert.equal((await gatekeeper.check(ISSUE, FIXED, 1)).outcome, 'merged');
  assert.deepEqual(naps, [15_000, 15_000, 15_000, 15_000]);
});

test('an analysis of the merge commit of this pull request counts too', async () => {
  const { gatekeeper } = make(stubSonar({ status: 'OK', sha: 'm1' }));
  assert.equal((await gatekeeper.check(ISSUE, FIXED, 1)).outcome, 'merged');
});

test('no result after 4 minutes: it throws and merges nothing', async () => {
  const { gatekeeper, world, naps } = make(stubSonar(undefined));
  await assert.rejects(gatekeeper.check(ISSUE, FIXED, 1), /4 minutes/);
  assert.equal(naps.reduce((sum, ms) => sum + ms, 0), 240_000);
  assert.equal(world.mergedSha, undefined);
  assert.equal(world.labels[12], undefined);
});

test('first failed gate: exact violations go to memory and to the Surgeon, no merge', async () => {
  const { gatekeeper, world, config, memory } = make(stubSonar(FAILED));
  const result = await gatekeeper.check(ISSUE, FIXED, 1);
  assert.equal(result.outcome, 'retry');
  assert.deepEqual(result.violations.map((entry) => entry.rule), ['python:S2245']);
  assert.deepEqual(memory.lessons, [{ text: 'python:S2245: Use a secure generator', tags: ['sonar', 'python:S2245'] }]);
  assert.deepEqual(eventNames(config), ['pr_opened', 'gate_failed', 'memory_stored']);
  assert.equal(caseFile(config).gate, 'failed');
  assert.equal(world.mergedSha, undefined);
  assert.equal(world.labels[12], undefined);
});

test('second failed gate: needs-human, still no merge', async () => {
  const { gatekeeper, world, config } = make(stubSonar(FAILED));
  assert.deepEqual(await gatekeeper.check(ISSUE, FIXED, 2), { outcome: 'needs-human' });
  assert.deepEqual(world.labels[12], ['needs-human']);
  assert.equal(world.mergedSha, undefined);
  assert.equal(caseFile(config).status, 'needs-human');
  assert.equal(caseFile(config).gate, 'failed');
  const handed = readEvents(config).find((entry) => entry.event === 'needs_human');
  assert.match(handed.detail, /python:S2245/);
});

test('tests failed on GitHub Actions: needs-human at once, without waiting 4 minutes', async () => {
  const { gatekeeper, world, naps } = make(stubSonar(undefined));
  world.checkRuns.push({ app: { slug: 'github-actions' }, conclusion: 'failure' });
  assert.equal((await gatekeeper.check(ISSUE, FIXED, 1)).outcome, 'needs-human');
  assert.equal(naps.length, 0);
  assert.equal(world.mergedSha, undefined);
});

test('running it again after a crash repeats nothing', async () => {
  const { gatekeeper, world, config } = make(stubSonar(PASSED));
  await gatekeeper.check(ISSUE, FIXED, 1);
  const before = eventNames(config);
  assert.deepEqual(await gatekeeper.check(ISSUE, FIXED, 1), { outcome: 'merged' });
  assert.equal(world.count('POST /pulls'), 1);
  assert.equal(world.count('PUT /pulls/41/merge'), 1);
  assert.deepEqual(eventNames(config), before);
});

test('a crash after the merge but before the log: the log is completed', async () => {
  const { gatekeeper, world, config } = make(stubSonar(PASSED));
  await world.api.request('/pulls', { method: 'POST', body: JSON.stringify({ title: 't', head: 'fix/issue-12', base: 'main', body: '' }) });
  await world.api.request('/pulls/41/merge', { method: 'PUT', body: JSON.stringify({ sha: 'c1' }) });
  assert.equal((await gatekeeper.check(ISSUE, FIXED, 1)).outcome, 'merged');
  assert.equal(world.count('PUT /pulls/41/merge'), 1);
  assert.deepEqual(eventNames(config), ['pr_opened', 'merged', 'memory_stored']);
});

test('a merge whose answer got lost is not tried again', async () => {
  const { gatekeeper, world } = make(stubSonar(PASSED), { loseMergeAnswer: true });
  assert.equal((await gatekeeper.check(ISSUE, FIXED, 1)).outcome, 'merged');
  assert.equal(world.count('PUT /pulls/41/merge'), 1);
});

test('a merge conflict goes to a human after 3 tries, any other refusal is an error', async () => {
  const conflict = make(stubSonar(PASSED), { fail: { 'PUT /pulls/41/merge': 405 } });
  assert.equal((await conflict.gatekeeper.check(ISSUE, FIXED, 1)).outcome, 'needs-human');
  assert.equal(conflict.world.count('PUT /pulls/41/merge'), 3);
  assert.deepEqual(conflict.world.labels[12], ['needs-human']);
  const down = make(stubSonar(PASSED), { fail: { 'PUT /pulls/41/merge': 502 } });
  await assert.rejects(down.gatekeeper.check(ISSUE, FIXED, 1), /502/);
  assert.equal(down.world.labels[12], undefined);
});

test('a memory that fails does not stop a merge', async () => {
  const memory = { store: async () => { throw new Error('disk full'); } };
  const { gatekeeper, config } = make(stubSonar(PASSED), { memory });
  assert.equal((await gatekeeper.check(ISSUE, FIXED, 1)).outcome, 'merged');
  assert.ok(eventNames(config).includes('error'));
  assert.ok(!eventNames(config).includes('memory_stored'));
});

test('handOver(): label, case file and one event, also when it runs twice', async () => {
  const { gatekeeper, world, config } = make(stubSonar());
  await gatekeeper.handOver(ISSUE, 1, 'The full test suite fails:\nlong output');
  await gatekeeper.handOver(ISSUE, 1, 'The full test suite fails:\nlong output');
  assert.deepEqual(world.labels[12], ['needs-human']);
  assert.equal(caseFile(config).status, 'needs-human');
  assert.deepEqual(eventNames(config), ['needs_human']);
  assert.equal(readEvents(config)[0].detail, 'The full test suite fails: long output');
});
