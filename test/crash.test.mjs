import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createGitHub } from '../src/crew/github.mjs';
import { createCrewMemory } from '../src/crew/memory.mjs';
import { readRun } from '../src/crew/tirion.mjs';
import { ISSUE, givesTimeline, makeCrew, makeZoo, stubTirion, writesFix, writesRepro } from './helpers.mjs';

const stopped = { ok: false, error: 'stopped at the model-request limit' };

test('a git lock left by a killed process does not block the next run', async () => {
  const crew = makeCrew(makeZoo(), stubTirion(writesRepro, writesRepro));
  await crew.investigate(ISSUE);
  fs.writeFileSync(path.join(crew.config.workDir, 'detective', '.git', 'index.lock'), '');
  fs.rmSync(path.join(crew.config.stateDir, 'issue-12.json'));
  assert.equal((await crew.investigate(ISSUE)).verdict, 'confirmed');
});

test('a repro test written before the request limit is still used', async () => {
  const crew = makeCrew(makeZoo(), stubTirion({ ...writesRepro, ...stopped }));
  assert.equal((await crew.investigate(ISSUE)).verdict, 'confirmed');
});

test('a correct fix written before the request limit is still used', async () => {
  const crew = makeCrew(makeZoo(), stubTirion(writesRepro, givesTimeline, { ...writesFix, ...stopped }));
  await crew.investigate(ISSUE);
  assert.equal((await crew.fix(ISSUE)).ok, true);
});

test('a state file damaged by a power cut is made again', async () => {
  const crew = makeCrew(makeZoo(), stubTirion(writesRepro, writesRepro));
  await crew.investigate(ISSUE);
  fs.writeFileSync(path.join(crew.config.stateDir, 'issue-12.json'), '\0\0\0\0');
  assert.equal((await crew.investigate(ISSUE)).verdict, 'confirmed');
});

test('damaged memory does not stop the work', async () => {
  const zoo = makeZoo();
  const memoryFile = path.join(zoo.root, 'memory.db');
  fs.writeFileSync(memoryFile, 'x'.repeat(5_000));
  const crew = makeCrew(zoo, stubTirion(writesRepro, givesTimeline, writesFix), { memory: createCrewMemory({ memoryFile }) });
  assert.equal((await crew.investigate(ISSUE)).verdict, 'confirmed');
  assert.equal((await crew.fix(ISSUE)).ok, true);
});

test('a push that fails once is tried again without a new fix', async () => {
  const zoo = makeZoo();
  const seen = path.join(zoo.root, 'seen').replaceAll('\\', '/');
  fs.writeFileSync(path.join(zoo.remote, 'hooks', 'pre-receive'), `#!/bin/sh\nif [ ! -f "${seen}" ]; then touch "${seen}"; exit 1; fi\n`, { mode: 0o755 });
  const crew = makeCrew(zoo, stubTirion(writesRepro, givesTimeline, writesFix));
  await crew.investigate(ISSUE);
  assert.equal((await crew.fix(ISSUE)).ok, true);
  assert.equal(fs.existsSync(seen), true);
});

test('a Tirion that cannot start is unavailable, and token counts are not a refusal', () => {
  const read = (code, stdout, stderr) => readRun({ code, stdout, stderr, timedOut: false, durationMs: 1 });
  assert.equal(read(1, '', 'instance-registry identity changed before publication').unavailable, true);
  assert.equal(read(2, '', 'unexpected argument').unavailable, true);
  const limit = read(1, '{"outcome":{"status":"incomplete"}}', 'tirion: incomplete after 60s, 14,503 input tokens, session sess_42917503');
  assert.deepEqual([limit.unavailable, limit.rateLimited], [false, false]);
  assert.equal(read(1, '{"outcome":{"status":"failed"}}', 'Google 429 Too Many Requests').rateLimited, true);
});

test('a GitHub error page is reported with its status', async () => {
  const fetchImpl = async () => ({ ok: false, status: 404, json: async () => { throw new Error('not JSON'); } });
  const github = createGitHub({ zooRepo: 'o/r', githubToken: 't' }, { fetchImpl, retryDelayMs: 1 });
  await assert.rejects(github.listOpenBugs(), /404/);
});
