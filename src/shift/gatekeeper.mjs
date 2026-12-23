import { readJson, writeJson } from '../crew/files.mjs';
import fs from 'node:fs';

const WAIT_MS = 15_000;
const TRIES = 17;
const MERGE_TRIES = 3;
const MERGE_WAIT_MS = 5_000;
const MAX_DETAIL = 500;

export function createGatekeeper({ config, github, sonar, memory, events, sleep }) {
  const owner = config.zooRepo.split('/')[0];

  function short(text) {
    return String(text).replace(/\s+/g, ' ').trim().slice(0, MAX_DETAIL);
  }

  async function call(route, options = {}) {
    const { ok, status, data, error } = await github.request(route, options);
    if (!ok) {
      const err = new Error(error?.message || `Request failed with status ${status}`);
      err.status = status;
      throw err;
    }
    return data;
  }

  function alreadyLogged(issue, event, attempt, detail) {
    if (!fs.existsSync(config.eventsFile)) return false;
    const lines = fs.readFileSync(config.eventsFile, 'utf8').trim().split('\n');
    for (const line of lines) {
      try {
        const entry = JSON.parse(line);
        if (entry.issue === issue.number && entry.event === event && entry.attempt === attempt && entry.detail === detail) {
          return true;
        }
      } catch { /* skip damaged lines */ }
    }
    return false;
  }

  function logOnce(issue, event, attempt, detail, link) {
    const sDetail = short(detail);
    if (alreadyLogged(issue, event, attempt, sDetail)) return;
    events.emit('gatekeeper', issue, event, { attempt, detail: sDetail, link });
  }

  async function updateCase(issue, changes) {
    const path = `${config.casesDir}/issue-${issue.number}.json`;
    const current = readJson(path) || {};
    writeJson(path, { ...current, ...changes });
  }

  async function learn(issue, attempt, lesson, tags) {
    try {
      await memory.store(lesson, tags);
      logOnce(issue, 'memory_stored', attempt, lesson, null);
    } catch (e) {
      events.emit('gatekeeper', issue, 'error', { attempt, detail: e.message });
    }
  }

  async function handOver(issue, attempt, reason, changes = {}) {
    await call(`/issues/${issue.number}/labels`, {
      method: 'POST',
      body: JSON.stringify({ labels: ['needs-human'] }),
    });
    await updateCase(issue, { ...changes, status: 'needs-human' });
    logOnce(issue, 'needs_human', attempt, reason, null);
    return { outcome: 'needs-human' };
  }

  async function findPull(branch) {
    const list = await call(`/pulls?head=${encodeURIComponent(`${owner}:${branch}`)}&state=all&per_page=100`);
    return list.find(p => p.state === 'open' || p.merged_at);
  }

  async function openPull(issue, fixed) {
    const found = await findPull(fixed.branch);
    if (found) {
      logOnce(issue, 'pr_opened', 1, `Pull request #${found.number}`, found.html_url);
      return found;
    }
    const repo = await call('');
    const pull = await call(`/pulls`, {
      method: 'POST',
      body: JSON.stringify({
        title: `Fix #${issue.number}: ${issue.title}`,
        head: fixed.branch,
        base: repo.default_branch,
        body: `Fixes #${issue.number}\n\nThe repro test is in tests/repro. This fix was written and checked by the Murphy Spec crew.`
      })
    });
    logOnce(issue, 'pr_opened', 1, `Pull request #${pull.number}`, pull.html_url);
    return pull;
  }

  async function belongs(gate, number, commit) {
    if (!gate || !gate.sha) return false;
    if (gate.sha === commit) return true;
    try {
      const pull = await call(`/pulls/${number}`);
      return pull.head.sha === commit && pull.merge_commit_sha === gate.sha;
    } catch {
      return false;
    }
  }

  async function testsFailed(commit) {
    const runs = await call(`/commits/${commit}/check-runs?per_page=100`);
    return runs.check_runs.some(r => r.app?.slug === 'github-actions' && r.conclusion === 'failure');
  }

  async function askOnce(number, commit) {
    const gate = await sonar.gate(number);
    if ((gate?.status === 'OK' || gate?.status === 'ERROR') && await belongs(gate, number, commit)) {
      if (gate.status === 'OK' && await testsFailed(commit)) return 'TESTS_FAILED';
      return gate.status;
    }
    if (await testsFailed(commit)) return 'TESTS_FAILED';
    return undefined;
  }

  async function waitForGate(number, commit) {
    for (let i = 0; i < TRIES; i++) {
      try {
        const answer = await askOnce(number, commit);
        if (answer) return answer;
      } catch { /* no answer yet */ }
      if (i < TRIES - 1) await sleep(WAIT_MS);
    }
    throw new Error(`No SonarQube result for pull request #${number} after 4 minutes`);
  }

  async function merge(pull, commit) {
    for (let i = 0; i < MERGE_TRIES; i++) {
      try {
        await call(`/pulls/${pull.number}/merge`, {
          method: 'PUT',
          body: JSON.stringify({ sha: commit, merge_method: 'squash' })
        });
        return undefined;
      } catch (err) {
        const fresh = await call(`/pulls/${pull.number}`);
        if (fresh.merged) return undefined;
        if (i < MERGE_TRIES - 1) await sleep(MERGE_WAIT_MS);
        else return err;
      }
    }
  }

  async function gateFailed(issue, pull, attempt) {
    const violations = await sonar.violations(pull.number);
    await updateCase(issue, { fix_pr: pull.html_url, gate: 'failed' });
    const text = violations.map(v => `${v.rule}: ${v.message}`).join('; ');
    logOnce(issue, 'gate_failed', attempt, text, sonar.link(pull.number));
    for (const v of violations) {
      await learn(issue, attempt, `${v.rule}: ${v.message}`, ['sonar', v.rule]);
    }
    if (attempt === 1) return { outcome: 'retry', violations };
    return handOver(issue, attempt, `The Quality Gate failed twice: ${text}`, { fix_pr: pull.html_url, gate: 'failed' });
  }

  async function gatePassed(issue, pull, fixed, attempt) {
    logOnce(issue, 'gate_passed', attempt, 'Quality Gate passed', sonar.link(pull.number));
    const refused = await merge(pull, fixed.commit);
    if (!refused) return merged(issue, pull, attempt);
    if (refused.status === 405 || refused.status === 409) {
      return handOver(issue, attempt, `GitHub refused the merge: ${refused.message}`, { fix_pr: pull.html_url, gate: 'passed' });
    }
    throw refused;
  }

  async function merged(issue, pull, attempt) {
    await updateCase(issue, { fix_pr: pull.html_url, gate: 'passed', status: 'merged' });
    logOnce(issue, 'merged', attempt, `Pull request #${pull.number} merged`, pull.html_url);
    await learn(issue, attempt, `The fix for "${issue.title}" passed the Quality Gate on attempt ${attempt}`, ['success']);
    return { outcome: 'merged' };
  }

  async function check(issue, fixed, attempt) {
    const pull = await openPull(issue, fixed);
    if (pull.merged_at) return merged(issue, pull, attempt);
    const answer = await waitForGate(pull.number, fixed.commit);
    if (answer === 'TESTS_FAILED') return handOver(issue, attempt, 'The tests failed on GitHub Actions', { fix_pr: pull.html_url });
    if (answer === 'ERROR') return gateFailed(issue, pull, attempt);
    return gatePassed(issue, pull, fixed, attempt);
  }

  return { check, handOver };
}
