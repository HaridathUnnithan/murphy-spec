import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createGitHub } from '../src/crew/github.mjs';
import { makeConfig, readEvents } from './shift-helpers.mjs';

const script = (name) => fileURLToPath(new URL(`../src/shift/${name}`, import.meta.url));

function start(name, env) {
  const clean = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(MURPHY_|SONAR_)/.test(key)));
  return spawnSync(process.execPath, [script(name)], { env: { ...clean, ...env }, encoding: 'utf8', timeout: 30_000 });
}

test('main.mjs refuses to start without its settings and names them', () => {
  const result = start('main.mjs', { MURPHY_ZOO_REPO: 'o/bug-zoo' });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /MURPHY_RUN_ID/);
  assert.match(result.stderr, /MURPHY_SONAR_PROJECT/);
  assert.doesNotMatch(result.stderr, /MURPHY_ZOO_REPO/);
});

test('main.mjs refuses a second shift at the same time', async () => {
  const config = makeConfig();
  const server = net.createServer();
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  const env = { MURPHY_ROOT: config.root, MURPHY_ZOO_REPO: 'o/bug-zoo', MURPHY_RUN_ID: 'r', MURPHY_SONAR_PROJECT: 'p', MURPHY_PORT: String(server.address().port) };
  const result = start('main.mjs', env);
  server.close();
  assert.equal(result.status, 2);
  assert.match(result.stderr, /already running/);
  assert.ok(!fs.existsSync(path.join(config.root, 'runs')));
});

test('shift.mjs starts the shift again after a crash, logs it, and stops after a clean end', () => {
  const config = makeConfig();
  const fake = path.join(config.root, 'fake-main.mjs');
  const counter = path.join(config.root, 'starts.txt');
  fs.writeFileSync(fake, `import fs from 'node:fs';\nfs.appendFileSync(${JSON.stringify(counter)}, 'x');\nprocess.exit(fs.readFileSync(${JSON.stringify(counter)}, 'utf8').length < 3 ? 1 : 0);\n`);
  const result = start('shift.mjs', { MURPHY_ROOT: config.root, MURPHY_RUN_ID: 'test-night', MURPHY_MAIN: fake, MURPHY_RESTART_MS: '10' });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(fs.readFileSync(counter, 'utf8'), 'xxx');
  assert.deepEqual(readEvents(config).map((entry) => entry.event), ['crashed', 'crashed']);
});

test('shift.mjs does not repeat a start that can never work', () => {
  const config = makeConfig();
  const result = start('shift.mjs', { MURPHY_ROOT: config.root, MURPHY_RUN_ID: 'test-night', MURPHY_RESTART_MS: '10' });
  assert.equal(result.status, 2);
  assert.deepEqual(readEvents(config), []);
});

test('npm run shift starts shift.mjs and reads .env', () => {
  const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.scripts.shift, 'node --env-file-if-exists=.env src/shift/shift.mjs');
  assert.ok(pkg.dependencies['@future-agi/omega-core']);
});

test('github.mjs shares its request() with the Gatekeeper', async () => {
  const seen = [];
  const fetchImpl = async (url, options) => { seen.push([options.method, url]); return { ok: true, status: 200, json: async () => ({ default_branch: 'main' }) }; };
  const github = createGitHub({ ...makeConfig(), githubToken: 't' }, { fetchImpl });
  assert.equal((await github.request('')).data.default_branch, 'main');
  assert.deepEqual(seen, [['GET', 'https://api.github.com/repos/o/bug-zoo']]);
});
