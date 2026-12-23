// What the crew did not get to, or could not finish, must be in the log. The morning report reads nothing else.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createNight } from '../src/shift/night.mjs';
import { ISSUE, makeConfig, makeEvents, readEvents, stubGitHub } from './shift-helpers.mjs';

const HOUR = 3_600_000;
const LATE = { number: 13, title: 'Name looks wrong', body: 'it prints\nquestion marks', url: 'https://github.com/o/bug-zoo/issues/13' };

async function runNight({ investigate, check, issues, hours = 6 }) {
  const config = makeConfig(undefined, { hours });
  const events = makeEvents(config);
  const clock = { time: Date.now() };
  const crew = {
    events,
    github: stubGitHub({ issues }).api,
    investigate: async (issue) => {
      events.emit('detective', issue, 'issue_received', { detail: issue.title });
      return investigate();
    },
    fix: async () => ({ ok: true, branch: 'fix/issue-12', commit: 'c1' }),
  };
  const sleep = (ms) => new Promise((resolve) => {
    if (ms > 6 * HOUR) return;
    clock.time += Math.max(0, ms);
    setImmediate(resolve);
  });
  let atReport = [];
  const report = async () => { atReport = readEvents(config); };
  const gatekeeper = { check, handOver: async () => ({ outcome: 'needs-human' }) };
  await createNight({ config, crew, gatekeeper, report, sleep, now: () => clock.time, pollIntervalMs: 50 }).run();
  return atReport;
}

test('a bug that nobody started is in the log before the last report', async () => {
  // The first bug hits the quota, and the night is over before the 15-minute wait is.
  const entries = await runNight({ issues: [ISSUE, LATE], hours: 0.2, investigate: async () => ({ ok: false, retryable: true, error: 'quota' }) });
  const late = entries.filter((entry) => entry.issue === 13);
  assert.equal(late.length, 1);
  assert.equal(late[0].event, 'issue_received');
  assert.equal(late[0].detail, 'Name looks wrong: it prints question marks');
  assert.equal(late[0].link, LATE.url);
  assert.equal(entries.filter((entry) => entry.issue === 12 && entry.event === 'issue_received').length, 1, 'a started bug is not logged again');
});

test('a failed Gatekeeper step leaves its reason in the log', async () => {
  const entries = await runNight({
    issues: [ISSUE],
    investigate: async () => ({ ok: true, verdict: 'confirmed' }),
    check: async () => { throw new Error('No SonarQube result for pull request #41 after 4 minutes'); },
  });
  const errors = entries.filter((entry) => entry.event === 'error' && entry.issue === 12);
  assert.equal(errors.length, 3, 'one for each try');
  assert.equal(errors[0].agent, 'gatekeeper');
  assert.match(errors[0].detail, /No SonarQube result/);
});

test('bug 1 is not mistaken for bug 12, which is in the log', async () => {
  const entries = await runNight({ issues: [ISSUE, { ...LATE, number: 121 }], hours: 0.2, investigate: async () => ({ ok: false, retryable: true, error: 'quota' }) });
  assert.equal(entries.filter((entry) => entry.issue === 121).length, 1);
  const other = await runNight({ issues: [{ ...ISSUE, number: 1 }, { ...LATE, number: 12 }], hours: 0.2, investigate: async () => ({ ok: false, retryable: true, error: 'quota' }) });
  assert.equal(other.filter((entry) => entry.issue === 12).length, 1);
});
