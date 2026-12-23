import fs from 'node:fs';
import path from 'node:path';
import { readJson, writeJson, readState, writeState } from './files.mjs';
import { checkSteps, stepsFromTraceback } from './timeline.mjs';
import { createFixCheck } from './fixcheck.mjs';
import { extractJson } from './tirion.mjs';

function sonarPath(error) {
  const comp = error.file || error.component;
  if (!comp) return '';
  const idx = comp.indexOf(':');
  const pathPart = idx !== -1 ? comp.slice(idx + 1) : comp;
  return pathPart.replace(/\\/g, '/');
}

function sonarLine(error) {
  return `${error.rule} ${sonarPath(error)}:${error.line} ${error.message}`;
}

function failure(error, flags) {
  return { ok: false, needsHuman: false, retryable: false, error, ...flags };
}

export function createFix({ config, tirion, fixer = tirion, github, memory, events, workspace, pytest, prompts, comments }) {
  const { check } = createFixCheck({ config, workspace, pytest });

  function caseFilePath(issue) {
    const num = typeof issue === 'object' && issue !== null ? issue.number : issue;
    return path.join(config.casesDir, `issue-${num}.json`);
  }

  function writeInside(file, text) {
    const fullPath = path.join(workspace.root, file);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, text, 'utf8');
  }

  async function pushedAttempt(branch) {
    const commit = (await workspace.git(['rev-parse', '--verify', '-q', `origin/${branch}`], { allowFail: true }))?.trim();
    if (!commit) return { attempt: 0 };
    const message = await workspace.git(['log', '-1', '--format=%B', `origin/${branch}`], { allowFail: true });
    const match = /^Murphy-Attempt: (\d+)$/m.exec(message || '');
    return { commit, attempt: Number(match?.[1] ?? 0) };
  }

  async function findSteps(issue, state) {
    writeInside(state.caseFile.repro_test, state.testText);
    const answer = await tirion.ask(prompts.timeline(issue, state), { cwd: workspace.root, mode: 'ask' });
    if (answer.unavailable) throw new Error(answer.error);
    const steps = answer.ok ? checkSteps(workspace.root, extractJson(answer.text, 'timeline')?.timeline) : [];
    const found = steps.length > 0 ? steps : stepsFromTraceback(workspace.root, state.output);
    await workspace.undo(await workspace.changedFiles());
    return found;
  }

  async function explain(issue, state, log) {
    if (state.casePosted) return;
    const timeline = await findSteps(issue, state);
    const casePath = caseFilePath(issue);
    const existingCase = readJson(casePath) || state.caseFile || {};
    const caseFile = { ...existingCase, timeline };
    writeJson(casePath, caseFile);
    const { marker, text } = comments.caseFile(issue, caseFile);
    const res = await github.commentOnce(issue.number, marker, text);
    log('case_posted', { link: res.url });
    state.casePosted = true;
    writeState(config, issue.number, state);
  }

  async function checkout(job) {
    await workspace.git(['checkout', '-q', '-B', job.branch, job.pushed ? `origin/${job.branch}` : `origin/${job.base}`]);
    const committed = await workspace.show('HEAD', job.testFile);
    if (committed !== undefined) {
      job.testText = committed;
      return;
    }
    writeInside(job.testFile, job.testText);
    await workspace.git(['add', job.testFile]);
    await workspace.git(['commit', '-q', '-m', `Add a failing test for #${job.issue.number}`]);
  }

  async function oneRound(job, problem) {
    const answer = await fixer.ask(
      prompts.fix({
        issue: job.issue,
        testFile: job.testFile,
        testText: job.testText,
        timeline: job.timeline,
        lessons: job.lessons,
        sonarLines: job.sonarLines,
        problem
      }),
      { cwd: workspace.root, mode: 'build' }
    );
    if (answer.unavailable) throw new Error(answer.error);
    // A run that hits its limit may still have written a good fix, so the edits are always checked.
    const result = await check(job);
    if (result.ok || answer.ok) return result;
    return { ok: false, problem: `The last run did not finish: ${answer.error}\n${result.problem}` };
  }

  async function commitAndPush(job, files) {
    await workspace.git(['add', '-A', '--', ...files]);
    const title = job.issue.title.replace(/\s+/g, ' ').trim();
    const inputMsg = `Fix #${job.issue.number}: ${title}\n\nMurphy-Attempt: ${job.attempt}\n`;
    await workspace.git(['commit', '-q', '-F', '-'], { input: inputMsg });
    await workspace.undo(await workspace.changedFiles());
    await workspace.git(['push', '-q', 'origin', `HEAD:refs/heads/${job.branch}`]);
    return workspace.head();
  }

  async function repair(job, state, log) {
    await checkout(job);
    const issueText = [job.issue.title, job.issue.body, ...(job.sonarLines || [])].join(' ');
    job.lessons = await memory.recall(issueText).catch(() => []);
    
    const first = await oneRound(job);
    const result = first.ok ? first : await oneRound(job, first.problem);
    if (!result.ok) {
      state.fixFailed = { attempt: job.attempt, error: result.problem };
      writeState(config, job.issue.number, state);
      const firstLine = (result.problem || '').split(/\r?\n/)[0];
      log('error', { attempt: job.attempt, detail: firstLine });
      return failure(result.problem, { needsHuman: true });
    }
    const commit = await commitAndPush(job, result.files);
    log('fix_done', { attempt: job.attempt, detail: `Repro test and full test suite pass on ${job.branch}` });
    return { ok: true, branch: job.branch, commit, attempt: job.attempt, caseFile: readJson(caseFilePath(job.issue)) };
  }

  async function work(issue, state, sonarErrors, attempt, log) {
    const base = await workspace.prepare();
    const branch = `fix/issue-${issue.number}`;
    const pushed = await pushedAttempt(branch);
    if (pushed.attempt >= attempt) {
      return { ok: true, resumed: true, branch, commit: pushed.commit, attempt: pushed.attempt, caseFile: readJson(caseFilePath(issue)) };
    }
    await explain(issue, state, log);
    const sonarLines = sonarErrors.map(sonarLine);
    if (attempt === 1) {
      log('fix_started', { attempt });
    } else {
      log('retried', { attempt, detail: sonarLines.join('; ').slice(0, 500) });
    }
    const caseData = readJson(caseFilePath(issue)) || state.caseFile || {};
    const timeline = caseData.timeline || [];
    const testFile = state.caseFile.repro_test;
    const job = {
      issue,
      branch,
      base,
      attempt,
      testFile,
      testText: state.testText,
      timeline,
      sonarLines,
      pushed: Boolean(pushed.commit),
      flagged: sonarErrors.some(error => sonarPath(error) === testFile)
    };
    return repair(job, state, log);
  }

  return async function fix(issue, sonarErrors = []) {
    const started = Date.now();
    const log = (event, extra) => events.emit('surgeon', issue, event, { durationMs: Date.now() - started, ...extra });
    try {
      const state = readState(config, issue.number);
      if (!state || (state.verdict !== 'confirmed' && state.verdict !== 'intermittent')) {
        return failure(`Issue ${issue.number} is not reproduced`);
      }
      const attempt = sonarErrors?.length > 0 ? 2 : 1;
      if (state.fixFailed?.attempt === attempt) {
        return failure(state.fixFailed.error, { needsHuman: true });
      }
      return await workspace.exclusive(() => work(issue, state, sonarErrors, attempt, log));
    } catch (error) {
      try {
        log('error', { detail: error.message });
      } catch {
        // ignore log error
      }
      return failure(error.message, { retryable: true });
    }
  };
}
