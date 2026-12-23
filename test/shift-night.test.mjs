import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createNight } from '../src/shift/night.mjs';
import { ISSUE, VIOLATION, eventNames, makeConfig, makeEvents, readEvents, stubGitHub } from './shift-helpers.mjs';

const HOUR = 3_600_000;

/** A night on a fake clock: every sleep moves the clock, so 6 hours take a moment. */
function make({ investigate, fix, check, issues, config = makeConfig(), listOpenBugs, report, clock = { time: Date.now() } } = {}) {
  const calls = [];
  const note = (name, answer) => async (...args) => { calls.push([name, ...args]); return answer(...args); };
  const github = stubGitHub({ issues }).api;
  if (listOpenBugs) github.listOpenBugs = listOpenBugs;
  const crew = {
    events: makeEvents(config),
    github,
    investigate: note('investigate', investigate ?? (async () => ({ ok: true, verdict: 'confirmed' }))),
    fix: note('fix', fix ?? (async () => ({ ok: true, branch: 'fix/issue-12', commit: 'c1' }))),
  };
  const gatekeeper = {
    check: note('check', check ?? (async () => ({ outcome: 'merged' }))),
    handOver: note('handOver', async () => ({ outcome: 'needs-human' })),
  };
  const sleep = (ms) => new Promise((resolve) => {
    // The 15-minute grace at the end is the only sleep longer than the night: let the loop win.
    if (ms > 6 * HOUR) return;
    clock.time += Math.max(0, ms);
    setImmediate(resolve);
  });
  const night = createNight({ config, crew, gatekeeper, report: note('report', report ?? (async () => {})), sleep, now: () => clock.time, pollIntervalMs: 50 });
  return { night, calls, config, clock, names: () => calls.map(([name]) => name).filter((name) => name !== 'report') };
}

test('a normal issue: investigate, fix, check, then a report; nothing runs twice in 6 hours', async () => {
  const start = Date.now();
  const { night, calls, names, clock } = make({ clock: { time: start } });
  await night.run();
  assert.deepEqual(names(), ['investigate', 'fix', 'check']);
  assert.deepEqual(calls.find(([name]) => name === 'check').slice(1), [ISSUE, { branch: 'fix/issue-12', commit: 'c1' }, 1]);
  assert.equal(calls.filter(([name]) => name === 'report').length, 2, 'one after the issue, one at the end');
  assert.equal(calls.at(-1)[0], 'report');
  assert.ok(clock.time - start >= 6 * HOUR);
});

test('an issue without a usable repro test goes to a person, and the next one starts without a wait', async () => {
  const next = { ...ISSUE, number: 13 };
  const clock = { time: Date.now() };
  const start = clock.time;
  let checkedAt;
  const { night, calls, names } = make({
    clock,
    issues: [ISSUE, next],
    investigate: async (issue) => (issue.number === 12 ? { ok: false, needsHuman: true, error: 'No usable repro test' } : { ok: true, verdict: 'confirmed' }),
    check: async () => {
      checkedAt = clock.time;
      return { outcome: 'merged' };
    },
  });
  await night.run();
  assert.deepEqual(names(), ['investigate', 'handOver', 'investigate', 'fix', 'check']);
  const handed = calls.find(([name]) => name === 'handOver');
  assert.deepEqual([handed[1].number, handed[3]], [12, 'No usable repro test']);
  assert.equal(checkedAt, start, 'no pause in between');
});

test('the log says when the shift ended, a full 6 hours after it started', async () => {
  const { night, config } = make({ issues: [] });
  await night.run();
  const details = readEvents(config).map((entry) => entry.detail);
  assert.deepEqual([details[0], details.at(-1)], ['Shift started', 'Shift ended']);
});

test('an unverified issue stops after the Detective', async () => {
  const { night, names } = make({ investigate: async () => ({ ok: true, verdict: 'unverified' }) });
  await night.run();
  assert.deepEqual(names(), ['investigate']);
});

test('a failed gate gives the violations to one more fix, and no more than one', async () => {
  const gate = { outcome: 'retry', violations: [VIOLATION] };
  const { night, calls, names } = make({ check: async (issue, fixed, attempt) => (attempt === 1 ? gate : { outcome: 'needs-human' }) });
  await night.run();
  assert.deepEqual(names(), ['investigate', 'fix', 'check', 'fix', 'check']);
  const fixes = calls.filter(([name]) => name === 'fix');
  assert.deepEqual(fixes[0][2], []);
  assert.deepEqual(fixes[1][2], [VIOLATION]);
  assert.equal(calls.filter(([name]) => name === 'check')[1][3], 2);
});

test('a fix that needs a human goes to handOver, not to a pull request', async () => {
  const { night, calls, names } = make({ fix: async () => ({ ok: false, needsHuman: true, error: 'The full test suite fails' }) });
  await night.run();
  assert.deepEqual(names(), ['investigate', 'fix', 'handOver']);
  assert.deepEqual(calls.find(([name]) => name === 'handOver').slice(1), [ISSUE, 1, 'The full test suite fails']);
});

test('issues are handled one at a time, oldest first, and a late one is picked up', async () => {
  const issues = [{ ...ISSUE, number: 15 }, { ...ISSUE, number: 13 }];
  let working = 0;
  const investigate = async () => {
    working += 1;
    assert.equal(working, 1);
    await new Promise((resolve) => { setTimeout(resolve, 20); });
    working -= 1;
    if (issues.length === 2) issues.push({ ...ISSUE, number: 20 });
    return { ok: true, verdict: 'unverified' };
  };
  const { night, calls } = make({ issues, investigate });
  await night.run();
  assert.deepEqual(calls.filter(([name]) => name === 'investigate').map(([, issue]) => issue.number), [13, 15, 20]);
});

test('an issue that keeps failing is given up and the next one still gets its turn', async () => {
  const issues = [ISSUE, { ...ISSUE, number: 13 }];
  const investigate = async (issue) => (issue.number === 12 ? { ok: false, retryable: true, error: 'quota' } : { ok: true, verdict: 'unverified' });
  const { night, calls } = make({ issues, investigate });
  await night.run();
  assert.deepEqual(calls.filter(([name]) => name === 'investigate').map(([, issue]) => issue.number), [12, 12, 12, 13]);
});

test('GitHub down all night: the shift goes on, logs the problem once and still reports', async () => {
  const { night, calls, config } = make({ listOpenBugs: async () => { throw new Error('no Wi-Fi'); } });
  await night.run();
  const errors = readEvents(config).filter((entry) => entry.event === 'error');
  assert.equal(errors.length, 1);
  assert.match(errors[0].detail, /no Wi-Fi/);
  assert.equal(calls.at(-1)[0], 'report');
});

test('a report that fails does not end the shift', async () => {
  const { night, names } = make({ report: async () => { throw new Error('page broken'); } });
  await night.run();
  assert.deepEqual(names(), ['investigate', 'fix', 'check']);
});

test('a second start keeps the first end time and logs resumed', async () => {
  const start = Date.now();
  const first = make({ clock: { time: start } });
  await first.night.run();
  assert.equal(readEvents(first.config)[0].event, 'idle_check');
  const late = { time: start + 7 * HOUR };
  const second = make({ config: first.config, clock: late });
  await second.night.run();
  assert.deepEqual(second.calls.map(([name]) => name), ['report'], 'after the end only the report is written');
  assert.equal(eventNames(first.config).filter((name) => name === 'resumed').length, 1);
});

test('an unfinished issue is finished after a restart, also when it is no longer open on GitHub', async () => {
  const config = makeConfig();
  const start = Date.now();
  const never = () => new Promise(() => {});
  const first = make({ config, clock: { time: start }, fix: never });
  first.night.run();
  while (!first.names().includes('fix')) await new Promise((resolve) => { setTimeout(resolve, 20); });
  config.recoverStaleAfterMs = 100;
  const second = make({ config, clock: { time: start + 1000 }, issues: [] });
  await new Promise((resolve) => { setTimeout(resolve, 150); });
  await second.night.run();
  assert.deepEqual(second.names(), ['fix', 'check']);
});

test('pulling the plug during a fix: the next start finishes that fix and repeats nothing else', { timeout: 60_000 }, async () => {
  const config = makeConfig();
  const child = fileURLToPath(new URL('shift-night-child.mjs', import.meta.url));
  const start = (mode) => spawn(process.execPath, [child, config.root, mode], { stdio: ['ignore', 'ignore', 'inherit'] });
  const calls = () => {
    const file = path.join(config.root, 'calls.txt');
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n') : [];
  };
  const until = async (name) => {
    for (let i = 0; i < 500 && !calls().includes(name); i++) await new Promise((resolve) => { setTimeout(resolve, 50); });
    assert.ok(calls().includes(name), `${name} was never reached: ${calls()}`);
  };
  const first = start('hang');
  await until('fix');
  first.kill('SIGKILL');
  await new Promise((resolve) => { first.once('exit', resolve); });
  const second = start('work');
  await until('report');
  second.kill('SIGKILL');
  assert.deepEqual(calls(), ['investigate', 'fix', 'fix', 'check', 'report']);
  const resumed = readEvents(config).filter((entry) => entry.event === 'resumed');
  assert.equal(resumed.length, 1);
});

test('resumed names the last logged step of an issue', async () => {
  const start = Date.now();
  const first = make({ clock: { time: start } });
  await first.night.run();
  fs.appendFileSync(first.config.eventsFile, '{"cut off');
  fs.appendFileSync(first.config.eventsFile, '\n');
  makeEvents(first.config).emit('surgeon', ISSUE, 'fix_started', { attempt: 1 });
  await make({ config: first.config, clock: { time: start + 7 * HOUR } }).night.run();
  assert.match(readEvents({ eventsFile: withoutDamage(first.config.eventsFile) }).find((entry) => entry.event === 'resumed').detail, /#12 fix_started/);
});

function withoutDamage(file) {
  const good = fs.readFileSync(file, 'utf8').split('\n').filter((line) => line.endsWith('}')).join('\n');
  fs.writeFileSync(file, good);
  return file;
}
