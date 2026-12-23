import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createDurable } from '../src/shift/durable.mjs';
import { ISSUE, makeConfig } from './shift-helpers.mjs';

const MINUTE = 60_000;

function make(handlers, { config = makeConfig(), ...options } = {}) {
  const naps = [];
  const clock = { time: Date.now() };
  const sleep = async (ms) => { naps.push(ms); clock.time += Math.max(0, ms); };
  const durable = createDurable({ config, handlers, sleep, now: () => clock.time, pollIntervalMs: 50, ...options });
  return { config, durable, naps };
}

test('a step runs its handler as an Omega run, without a model', async () => {
  const seen = [];
  const { durable, config } = make({ detective: async (payload) => { seen.push(payload); return { verdict: 'confirmed' }; } });
  await durable.open();
  const issue = { ...ISSUE, title: 'പേര് കാണുന്നില്ല "quoted"' };
  assert.deepEqual(await durable.step('detective', issue, 1, { extra: [1] }), { verdict: 'confirmed' });
  assert.deepEqual(seen, [{ issue, attempt: 1, extra: [1] }]);
  assert.ok(fs.existsSync(path.join(config.stateDir, 'omega-runs.json')));
});

test('a finished step is not run again, also by a new process', async () => {
  let calls = 0;
  const handlers = { surgeon: async () => { calls += 1; return { commit: 'c1' }; } };
  const first = make(handlers);
  await first.durable.step('surgeon', ISSUE, 1);
  const second = make(handlers, { config: first.config });
  await second.durable.open();
  assert.deepEqual(await second.durable.step('surgeon', ISSUE, 1), { commit: 'c1' });
  assert.equal(calls, 1);
  assert.equal(second.durable.dispatchedCount(), 0);
  await second.durable.step('surgeon', ISSUE, 2);
  assert.equal(calls, 2, 'attempt 2 is a step of its own');
  assert.equal(second.durable.dispatchedCount(), 1);
});

test('a failing step is tried 3 times, 15 and 60 minutes apart, then given up for good', async () => {
  let calls = 0;
  const handlers = { detective: async () => { calls += 1; throw new Error('Gemini said 429, rate limited'); } };
  const { durable, naps, config } = make(handlers);
  assert.deepEqual(await durable.step('detective', ISSUE, 1), { halted: 'gave-up' });
  assert.equal(calls, 3);
  assert.equal(naps.length, 2);
  assert.ok(Math.abs(naps[0] - 15 * MINUTE) < MINUTE, `first wait was ${naps[0]} ms`);
  assert.ok(Math.abs(naps[1] - 60 * MINUTE) < 16 * MINUTE, `second wait was ${naps[1]} ms`);
  const again = make(handlers, { config });
  assert.deepEqual(await again.durable.step('detective', ISSUE, 1), { halted: 'gave-up' });
  assert.equal(calls, 3);
});

test('an issue without a usable repro test waits 1 minute, not 15 and 60', async () => {
  let calls = 0;
  const { durable, naps } = make({ detective: async () => { calls += 1; throw new Error('No usable repro test: You did not write it.'); } });
  assert.deepEqual(await durable.step('detective', ISSUE, 1), { halted: 'gave-up' });
  assert.equal(calls, 3);
  assert.equal(naps.length, 2);
  assert.ok(naps.every((ms) => ms <= 2 * MINUTE), `waits were ${naps} ms`);
});

test('a step that works on the second try gives its result', async () => {
  let calls = 0;
  const { durable } = make({ detective: async () => { calls += 1; if (calls === 1) throw new Error('Wi-Fi down'); return { verdict: 'confirmed' }; } });
  assert.deepEqual(await durable.step('detective', ISSUE, 1), { verdict: 'confirmed' });
});

test('nothing new starts once the night is over', async () => {
  let calls = 0;
  const { durable } = make({ detective: async () => { calls += 1; return {}; } }, { isOver: () => true });
  assert.deepEqual(await durable.step('detective', ISSUE, 1), { halted: 'night-over' });
  assert.equal(calls, 0);
});

test('runOnce() runs every time, also after the night is over', async () => {
  let calls = 0;
  const { durable } = make({ reporter: async () => { calls += 1; } }, { isOver: () => true });
  assert.equal((await durable.runOnce('reporter')).status, 'succeeded');
  assert.equal((await durable.runOnce('reporter')).status, 'succeeded');
  assert.equal(calls, 2);
});

test('knownIssues() remembers every issue the Detective got', async () => {
  const { durable } = make({ detective: async () => ({}), surgeon: async () => ({}) });
  assert.deepEqual(await durable.knownIssues(), []);
  await durable.step('detective', ISSUE, 1);
  await durable.step('surgeon', ISSUE, 1);
  assert.deepEqual(await durable.knownIssues(), [ISSUE]);
});

test('open() puts a damaged store aside instead of failing all night', async () => {
  const { durable, config } = make({ detective: async () => ({ verdict: 'confirmed' }) });
  fs.mkdirSync(config.stateDir, { recursive: true });
  fs.writeFileSync(path.join(config.stateDir, 'omega-runs.json'), '{"runs": [');
  await durable.open();
  assert.deepEqual(await durable.step('detective', ISSUE, 1), { verdict: 'confirmed' });
  assert.ok(fs.readdirSync(config.stateDir).some((name) => name.includes('damaged')));
});
