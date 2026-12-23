import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createCrew } from '../src/crew/index.mjs';
import { loadConfig } from '../src/crew/config.mjs';

const GIT = process.env.MURPHY_GIT ?? 'git';
const git = (cwd, ...args) => execFileSync(GIT, ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'core.autocrlf=false', ...args], { cwd, stdio: 'pipe', encoding: 'utf8' });

export const BUGGY = 'def average(values):\n    """Return the mean. An empty list gives 0."""\n    return sum(values) / len(values)\n';
export const FIXED = 'def average(values):\n    """Return the mean. An empty list gives 0."""\n    if not values:\n        return 0\n    return sum(values) / len(values)\n';
export const REPRO = 'from shop import average\n\n\ndef test_empty_list_gives_zero():\n    assert average([]) == 0\n';
export const ISSUE = { number: 12, title: 'It crashes when there is nothing', body: 'pls fix', html_url: 'https://github.com/o/bug-zoo/issues/12' };

/** A small bug-zoo with a bare "remote", so clone, push and fetch are real. */
export function makeZoo() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'murphy-'));
  const seed = path.join(root, 'seed');
  fs.mkdirSync(path.join(seed, 'tests'), { recursive: true });
  fs.writeFileSync(path.join(seed, 'shop.py'), BUGGY);
  fs.writeFileSync(path.join(seed, 'conftest.py'), '');
  fs.writeFileSync(path.join(seed, 'tests', 'test_shop.py'), 'from shop import average\n\n\ndef test_average():\n    assert average([1, 3]) == 2\n');
  git(seed, 'init', '-q', '-b', 'main');
  git(seed, 'add', '-A');
  git(seed, 'commit', '-qm', 'seed');
  git(root, 'clone', '-q', '--bare', seed, 'remote.git');
  const remote = path.join(root, 'remote.git');
  Object.assign(process.env, { GIT_AUTHOR_NAME: 'crew', GIT_AUTHOR_EMAIL: 'crew@example.com', GIT_COMMITTER_NAME: 'crew', GIT_COMMITTER_EMAIL: 'crew@example.com' });
  return { root, remote, show: (ref) => git(remote, 'show', ref), branches: () => git(remote, 'branch', '--format=%(refname:short)').trim().split('\n') };
}

/** Stub Tirion: each step edits files and gives an answer. Every prompt is recorded. */
export function stubTirion(...steps) {
  const calls = [];
  return {
    calls,
    async ask(prompt, { cwd, mode = 'build' }) {
      const step = steps[calls.length];
      calls.push({ prompt, cwd, mode });
      if (!step) throw new Error('Unexpected Tirion call');
      for (const [file, text] of Object.entries(step.files ?? {})) {
        fs.mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
        fs.writeFileSync(path.join(cwd, file), text);
      }
      return { ok: step.ok ?? true, text: step.text ?? '', error: step.error, durationMs: 1, timedOut: step.timedOut ?? false, unavailable: step.unavailable ?? false };
    },
  };
}

export function stubGitHub() {
  const comments = [];
  return {
    comments,
    async commentOnce(issue, marker, text) {
      const existing = comments.find((comment) => comment.issue === issue && comment.marker === marker);
      if (!existing) comments.push({ issue, marker, text });
      return { url: `https://github.com/o/bug-zoo/issues/${issue}#c`, created: !existing };
    },
  };
}

export function makeCrew(zoo, tirion, { github = stubGitHub(), memory = { recall: async () => [] }, ...parts } = {}) {
  const config = loadConfig({ MURPHY_ROOT: path.join(zoo.root, 'murphy'), MURPHY_ZOO_REPO: 'o/bug-zoo', MURPHY_ZOO_URL: zoo.remote, MURPHY_RUN_ID: 'test-run', ...(process.env.MURPHY_PYTHON ? { MURPHY_PYTHON: process.env.MURPHY_PYTHON } : {}) }, { runGapMs: 0, gitWaitMs: 10 });
  const crew = createCrew({ config, tirion, github, memory, ...parts });
  return {
    ...crew,
    github,
    eventNames: () => fs.readFileSync(crew.events.file, 'utf8').trim().split('\n').map((line) => JSON.parse(line).event),
    caseFile: (issue = 12) => JSON.parse(fs.readFileSync(path.join(config.casesDir, `issue-${issue}.json`), 'utf8')),
  };
}

export const TEST_FILE = 'tests/repro/test_issue_12.py';
export const writesRepro = { files: { [TEST_FILE]: REPRO }, text: 'Done {"hypotheses": ["division by zero", "None input"], "expected_from": "shop.py"}' };
export const givesTimeline = { text: '```json\n{"timeline":[{"step":1,"what":"average([]) is called","evidence":"shop.py:1"},{"step":2,"what":"len is 0","evidence":"shop.py:3 return sum"},{"step":3,"what":"made up","evidence":"nothere.py:9"}]}\n```' };
export const writesFix = { files: { 'shop.py': FIXED }, text: 'Guarded the empty list.' };
