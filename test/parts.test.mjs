import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { run, safeEnv } from '../src/crew/proc.mjs';
import { extractJson, readRun, tirionEnv } from '../src/crew/tirion.mjs';
import { createGitHub } from '../src/crew/github.mjs';
import { createCrewMemory } from '../src/crew/memory.mjs';

test('a hanging program and its children are stopped at the timeout', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'murphy-')), 'beat');
  const child = `setInterval(()=>require('fs').writeFileSync(${JSON.stringify(file)},String(Date.now())),50)`;
  const parent = `require('child_process').spawn(process.execPath,['-e',${JSON.stringify(child)}],{stdio:'inherit'});setInterval(()=>{},1000)`;
  const result = await run(process.execPath, ['-e', parent], { timeoutMs: 1_000 });
  assert.equal(result.timedOut, true);
  assert.ok(result.durationMs < 8_000);
  const last = fs.readFileSync(file, 'utf8');
  await new Promise((resolve) => { setTimeout(resolve, 400); });
  assert.equal(fs.readFileSync(file, 'utf8'), last, 'the grandchild is gone too');
});

test('a missing program is a result, not an exception', async () => {
  assert.equal((await run('no-such-program-xyz', [])).code, null);
});

test('model-written code does not see credentials', () => {
  const env = safeEnv({}, { PATH: 'x', GITHUB_TOKEN: 'a', GEMINI_API_KEY: 'b', SONAR_TOKEN: 'c' });
  assert.deepEqual(Object.keys(env).sort(), ['PATH', 'PYTHONDONTWRITEBYTECODE', 'PYTHONUTF8']);
});

test('Tirion keeps its model key but not the GitHub and Sonar tokens', () => {
  const env = tirionEnv({ GEMINI_API_KEY: 'b', GITHUB_TOKEN: 'a', GH_TOKEN: 'a', SONAR_TOKEN: 'c' });
  assert.equal(env.GEMINI_API_KEY, 'b');
  assert.deepEqual(Object.keys(env).filter((name) => name.endsWith('TOKEN')), []);
});

test('a used-up quota, a slow model and a request limit are told apart', () => {
  const read = (code, stdout, stderr = '', timedOut = false) => {
    const { ok, timedOut: slow, unavailable } = readRun({ code, stdout: JSON.stringify(stdout), stderr, timedOut, durationMs: 1 });
    return { ok, slow, unavailable };
  };
  const cancelled = { outcome: { status: 'cancelled' } };
  assert.deepEqual(read(0, { outcome: { status: 'completed' }, final_text: 'x' }), { ok: true, slow: false, unavailable: false });
  assert.deepEqual(read(143, cancelled, 'tirion: provider retry 1, rate limited, retrying in 0s, quota exceeded'), { ok: false, slow: false, unavailable: true });
  assert.deepEqual(read(143, cancelled), { ok: false, slow: true, unavailable: false });
  assert.deepEqual(read(null, '', '', true), { ok: false, slow: true, unavailable: false });
  assert.deepEqual(read(1, { outcome: { status: 'incomplete', reason: 'step_limit' } }), { ok: false, slow: false, unavailable: false });
  assert.deepEqual(read(1, { outcome: { status: 'failed' }, error: 'no provider' }), { ok: false, slow: false, unavailable: true });
});

test('JSON is found inside prose and code fences', () => {
  assert.deepEqual(extractJson('The {dict} is bad.\n```json\n{"hypotheses":["a {b}"]}\n``` ok}', 'hypotheses'), { hypotheses: ['a {b}'] });
  assert.equal(extractJson('none', 'x'), undefined);
});

test('a lost reply to a posted comment does not create a second one', async () => {
  const stored = [];
  const reply = (status, value) => ({ ok: status < 300, status, json: async () => value });
  const fetchImpl = async (_url, { method, body }) => {
    if (method === 'GET') return reply(200, stored);
    stored.push({ body: JSON.parse(body).body, html_url: 'u' });
    return reply(502, {}); // GitHub saved it, but the answer was lost
  };
  const github = createGitHub({ zooRepo: 'o/r', githubToken: 't', apiTimeoutMs: 1_000 }, { fetchImpl, retryDelayMs: 1 });
  assert.deepEqual(await github.commentOnce(1, '<!-- m -->', 'hi'), { url: 'u', created: false });
  assert.equal(stored.length, 1);
});

test('Omega Memory keeps a lesson once and recalls it for an unrelated report', async () => {
  const memoryFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'murphy-')), 'memory.json');
  const lesson = 'python:S5754: catch a specific exception, never a bare except';
  await createCrewMemory({ memoryFile }).store(lesson, ['sonar']);
  const later = createCrewMemory({ memoryFile });
  await later.store(lesson, ['sonar']);
  assert.deepEqual(await later.recall('name looks wrong in invoice'), [lesson]);
});
