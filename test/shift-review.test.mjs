// Found by simulating the 6-hour night: an expired token, a wait past the end, a push without network.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createGitHub } from '../src/crew/github.mjs';
import { createWorkspace } from '../src/crew/workspace.mjs';
import { createNight } from '../src/shift/night.mjs';
import { makeZoo } from './helpers.mjs';
import { ISSUE, makeConfig, makeEvents, stubGitHub } from './shift-helpers.mjs';

const MINUTE = 60_000;

/** A program named gh that gives another token each time it is asked. */
function fakeGh(folder) {
  const counter = path.join(folder, 'asked.txt');
  const script = path.join(folder, 'gh');
  fs.writeFileSync(script, `#!/bin/sh\necho x >> "${counter}"\necho "token-$(wc -l < "${counter}" | tr -d ' ')"\n`, { mode: 0o755 });
  return () => fs.readFileSync(counter, 'utf8').trim().split('\n').length;
}

// The stand-in for gh is a shell script, which Windows cannot start without a shell.
test('an expired token is renewed at once, for a write too', { skip: process.platform === 'win32' }, async () => {
  const config = makeConfig();
  const timesAsked = fakeGh(config.root);
  const before = process.env.PATH;
  process.env.PATH = `${config.root}${path.delimiter}${before}`;
  try {
    let valid = 'token token-1';
    let writes = 0;
    const fetchImpl = async (url, { method, headers }) => {
      if (headers.Authorization !== valid) return { ok: false, status: 401, json: async () => ({ message: 'Bad credentials' }) };
      if (method === 'POST') writes += 1;
      return { ok: true, status: 200, json: async () => ({}) };
    };
    const github = createGitHub({ ...config, githubToken: '' }, { fetchImpl, retryDelayMs: 1 });
    assert.equal((await github.request('')).ok, true);
    valid = 'token token-2';
    assert.equal((await github.request('/pulls', { method: 'POST', body: '{}' })).ok, true);
    assert.equal(writes, 1);
    assert.equal(timesAsked(), 2);
    valid = 'none';
    assert.equal((await github.request('')).status, 401, 'a login that is really gone is an error, not a loop');
    assert.equal(timesAsked(), 3);
  } finally {
    process.env.PATH = before;
  }
});

test('a wait after a failure stops at the end of the night', async () => {
  const start = Date.now();
  const clock = { time: start };
  const config = makeConfig(undefined, { hours: 0.5 });
  const sleep = (ms) => new Promise((resolve) => {
    if (ms === 45 * MINUTE) return; // The 15-minute grace after the end.
    clock.time += Math.max(0, ms);
    setImmediate(resolve);
  });
  const crew = {
    events: makeEvents(config),
    github: stubGitHub({ issues: [ISSUE] }).api,
    investigate: async () => ({ ok: false, retryable: true, error: 'quota' }),
    fix: async () => ({ ok: true }),
  };
  await createNight({ config, crew, gatekeeper: {}, report: async () => {}, sleep, now: () => clock.time, pollIntervalMs: 50 }).run();
  assert.ok(clock.time - start <= 31 * MINUTE, `the night ended after ${Math.round((clock.time - start) / MINUTE)} minutes`);
});

test('a push goes through when the network comes back', async () => {
  const zoo = makeZoo();
  const config = { ...makeConfig(path.join(zoo.root, 'murphy')), zooUrl: zoo.remote, gitWaitMs: 100 };
  const workspace = createWorkspace(config, 'surgeon');
  await workspace.prepare();
  fs.renameSync(zoo.remote, `${zoo.remote}.away`);
  const pushing = workspace.push('fix/issue-12');
  setTimeout(() => fs.renameSync(`${zoo.remote}.away`, zoo.remote), 500);
  await pushing;
  assert.ok(zoo.branches().includes('fix/issue-12'));
});
