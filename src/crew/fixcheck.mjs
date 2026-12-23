import fs from 'node:fs';
import path from 'node:path';

const PROTECTED = [
  /^tests\//,
  /^\.github\//,
  /test_.*\.py$/,
  /.*_test\.py$/,
  /conftest\.py$/,
  /sonar-project\.properties$/,
  /\.sonarcloud\.properties$/,
  /pyproject\.toml$/,
  /setup\.cfg$/,
  /pytest\.ini$/,
  /tox\.ini$/,
  /requirements.*\.txt$/,
  /\.gitignore$/
];

const SILENCED = /NOSONAR|\bnoqa\b|type:\s*ignore|pragma:\s*no\s*cover|pylint:\s*disable|pytest\.skip|mark\.skip|mark\.xfail/i;

function isProtected(file) {
  const normalized = file.replace(/\\/g, '/');
  return PROTECTED.some(p => p.test(normalized));
}

function hasSilenced(diff) {
  if (!diff) return false;
  return diff.split(/\r?\n/).some(line => line.startsWith('+') && !line.startsWith('+++') && SILENCED.test(line));
}

export function createFixCheck({ config, workspace, pytest }) {
  async function stillCatchesBug(job, text) {
    const dir = path.join(config.workDir, `base-check-${process.pid}-${Date.now()}`);
    await workspace.git(['worktree', 'add', '--force', '--detach', dir, `origin/${job.base}`]);
    try {
      fs.mkdirSync(path.dirname(path.join(dir, job.testFile)), { recursive: true });
      fs.writeFileSync(path.join(dir, job.testFile), text, 'utf8');
      const result = await pytest.repeat(dir, job.testFile, config.runs);
      return !result.broken && result.failures > 0;
    } finally {
      await workspace.git(['worktree', 'remove', '--force', dir], { allowFail: true });
    }
  }

  async function takeBackProtected(job) {
    const changed = (await workspace.changedFiles()).filter(isProtected);
    const file = path.join(workspace.root, job.testFile);
    const edited = job.flagged && changed.includes(job.testFile) && fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : undefined;
    await workspace.undo(changed);
    if (edited === undefined) return undefined;
    if (!(await stillCatchesBug(job, edited))) {
      return 'The edited repro test does not catch the bug any more. Keep what it checks.';
    }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, edited, 'utf8');
    return undefined;
  }

  async function addedText() {
    await workspace.git(['add', '-A']);
    const diff = await workspace.git(['diff', '--cached', '-U0', 'HEAD'], { allowFail: true });
    await workspace.git(['reset', '-q']);
    return diff || '';
  }

  async function check(job) {
    const problem = await takeBackProtected(job);
    if (problem) return { ok: false, problem };
    const files = await workspace.changedFiles();
    if (files.length === 0) {
      return { ok: false, problem: 'No application code was changed. Fix the code, not the tests.' };
    }
    const diff = await addedText();
    if (hasSilenced(diff)) {
      return { ok: false, problem: 'Do not silence checks (NOSONAR, noqa, skip): fix the cause.' };
    }
    const repro = await pytest.repeat(workspace.root, job.testFile, config.runs);
    if (repro.broken || repro.failures > 0) {
      return { ok: false, problem: `The repro test still fails:\n${repro.output.slice(-3000)}` };
    }
    const suite = await pytest.suite(workspace.root);
    if (!suite.ok) {
      return { ok: false, problem: `The full test suite fails:\n${suite.output.slice(-3000)}` };
    }
    return { ok: true, files };
  }

  return { check };
}
