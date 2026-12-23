import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/crew/config.mjs';
import { createEvents } from '../src/crew/events.mjs';

export const ISSUE = { number: 12, title: 'It crashes when there is nothing', body: 'pls fix', url: 'https://github.com/o/bug-zoo/issues/12' };
export const VIOLATION = { rule: 'python:S2245', component: 'o_bug-zoo:shop.py', line: 3, message: 'Use a secure generator' };

export function makeConfig(root = fs.mkdtempSync(path.join(os.tmpdir(), 'murphy-shift-')), extra = {}) {
  return loadConfig({ MURPHY_ROOT: root, MURPHY_ZOO_REPO: 'o/bug-zoo', MURPHY_RUN_ID: 'test-night' }, { sonarProject: 'o_bug-zoo', sonarToken: '', hours: 6, ...extra });
}

export function readEvents(config) {
  if (!fs.existsSync(config.eventsFile)) return [];
  return fs.readFileSync(config.eventsFile, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
}

export const eventNames = (config) => readEvents(config).map((entry) => entry.event);

export function caseFile(config, issue = 12) {
  return JSON.parse(fs.readFileSync(path.join(config.casesDir, `issue-${issue}.json`), 'utf8'));
}

/** GitHub for one repo, kept in memory. `fail` maps "METHOD /path" to a status for every such call. */
export function stubGitHub({ issues = [ISSUE], fail = {}, loseMergeAnswer = false } = {}) {
  const world = { issues, fail, pulls: [], labels: {}, checkRuns: [], calls: [], mergedSha: undefined };
  const answer = (data, status = 200) => ({ ok: true, status, data });
  const refuse = (status, message) => ({ ok: false, status, error: Object.assign(new Error(message), { status }) });
  const view = (pull) => ({ ...pull, merged: Boolean(pull.merged_at) });

  function pulls(method, route, body) {
    const number = Number(route.split('/')[2]);
    const pull = world.pulls.find((entry) => entry.number === number);
    if (route.endsWith('/merge')) {
      world.mergedSha = body.sha;
      Object.assign(pull, { merged_at: '2026-12-23T18:00:00Z', state: 'closed' });
      if (loseMergeAnswer) return refuse(undefined, 'connection lost');
      return answer({ merged: true });
    }
    if (number) return answer(view(pull));
    if (method === 'GET') {
      const head = new URLSearchParams(route.split('?')[1]).get('head');
      return answer(world.pulls.filter((entry) => head === `o:${entry.branch}`).map(view));
    }
    const created = { number: 40 + world.pulls.length + 1, state: 'open', merged_at: null, title: body.title, body: body.body, base: body.base, branch: body.head, head: { sha: 'c1' }, merge_commit_sha: 'm1' };
    created.html_url = `https://github.com/o/bug-zoo/pull/${created.number}`;
    world.pulls.push(created);
    return answer(created, 201);
  }

  world.api = {
    async request(route, { method = 'GET', body } = {}) {
      const data = body ? JSON.parse(body) : undefined;
      const name = `${method} ${route.split('?')[0]}`;
      world.calls.push(name);
      if (world.fail[name]) return refuse(world.fail[name], `refused with ${world.fail[name]}`);
      if (route === '') return answer({ default_branch: 'main' });
      if (route.startsWith('/pulls')) return pulls(method, route, data);
      if (route.includes('/check-runs')) return answer({ check_runs: world.checkRuns });
      if (route.endsWith('/labels')) {
        const number = Number(route.split('/')[2]);
        world.labels[number] = [...new Set([...(world.labels[number] ?? []), ...data.labels])];
        return answer(world.labels[number]);
      }
      return refuse(404, `no such route: ${name}`);
    },
    async listOpenBugs() {
      return world.issues;
    },
  };
  world.count = (name) => world.calls.filter((call) => call === name).length;
  return world;
}

/** SonarQube whose gate() gives the listed answers in turn and then repeats the last one. */
export function stubSonar(...gates) {
  const sonar = {
    asked: 0,
    async gate() {
      const next = gates[Math.min(sonar.asked, gates.length - 1)];
      sonar.asked += 1;
      if (next instanceof Error) throw next;
      return next;
    },
    violations: async () => [VIOLATION],
    link: (number) => `https://sonarcloud.io/summary/new_code?id=o_bug-zoo&pullRequest=${number}`,
  };
  return sonar;
}

export function stubMemory() {
  const lessons = [];
  return { lessons, store: async (text, tags) => { lessons.push({ text, tags }); return 'id'; }, recall: async () => [] };
}

export function makeEvents(config) {
  return createEvents(config);
}
