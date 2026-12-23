import fs from 'node:fs';
import path from 'node:path';
import { readState, writeState, writeJson } from './files.mjs';
import { extractJson } from './tirion.mjs';

function parseHypotheses(text) {
  const data = extractJson(text, 'hypotheses');
  return data?.hypotheses || [];
}

export function createDetective({ config, tirion, github, memory, events, workspace, pytest, prompts, comments }) {
  async function writeRepro({ issue, lessons, emit }) {
    const issueNum = issue.number;
    const repro_test = `tests/repro/test_issue_${issueNum}.py`;
    let currentPrompt = prompts.investigate(issue, lessons);
    let tries = 0;
    let hypotheses = [];
    let testResult;
    let hypothesesCaptured = false;

    async function askOnce(prompt) {
      const response = await tirion.ask(prompt, { mode: 'build', cwd: workspace.root });
      if (!response.ok) {
        throw new Error(response.error || 'Tirion failed');
      }

      const parsed = parseHypotheses(response.text);
      if (parsed.length > 0 || tries === 0) {
        hypotheses = parsed;
      }
      if (!hypothesesCaptured) {
        emit('hypotheses_ready', { detail: `${hypotheses.length} hypotheses` });
        hypothesesCaptured = true;
      }

      const changed = await workspace.changedFiles();
      const otherEdits = changed.filter(f => f !== repro_test);
      if (otherEdits.length > 0) {
        await workspace.undo(otherEdits);
      }

      emit('repro_test_written', { detail: repro_test });

      if (!fs.existsSync(path.join(workspace.root, repro_test))) {
        return { hypotheses, testText: '', result: null, problem: `You did not write tests/repro/test_issue_${issueNum}.py.` };
      }

      testResult = await pytest.repeat(workspace.root, repro_test, config.runs ?? 5);
      let testText = '';
      try {
        testText = fs.readFileSync(path.join(workspace.root, repro_test), 'utf8');
      } catch {
        // ignore
      }

      const runs = testResult.runs;
      const failures = testResult.failures;

      if (testResult.broken || runs === 0) {
        const lastOutput = (testResult.output || '').slice(-3000);
        const reason = testResult.broken ? 'The test was broken or failed to run correctly.' : 'The test did not produce any runs.';
        return { hypotheses, testText, result: testResult, problem: `${reason}\nLast output:\n${lastOutput}` };
      }

      return { hypotheses, testText, result: testResult, problem: undefined };
    }

    let attempt1 = await askOnce(currentPrompt);
    if (!attempt1.problem) {
      return { hypotheses: attempt1.hypotheses, testText: attempt1.testText, result: attempt1.result };
    }

    tries++;
    currentPrompt = prompts.reproAgain(issue, lessons, attempt1.problem, attempt1.result?.output || '');
    let attempt2 = await askOnce(currentPrompt);
    if (!attempt2.problem) {
      return { hypotheses: attempt2.hypotheses, testText: attempt2.testText, result: attempt2.result };
    }

    throw new Error(`No usable repro test: ${attempt2.problem}`);
  }

  function judge(result) {
    const runs = result.runs;
    const failures = result.failures;
    if (failures === runs) {
      return { verdict: 'confirmed', event: { name: 'repro_confirmed', detail: `Test failed ${runs}/${runs} runs` } };
    } else if (failures > 0) {
      return { verdict: 'intermittent', event: { name: 'repro_intermittent', detail: `Test failed ${failures}/${runs} runs` } };
    } else {
      return { verdict: 'unverified', event: { name: 'repro_unverified' } };
    }
  }

  function buildCaseFile(issue, hypotheses, testFile, result, verdict) {
    const issueNum = issue.number;
    const runs = result.runs;
    const failures = result.failures;
    return {
      issue: issueNum,
      title: issue.title,
      hypotheses,
      repro_test: testFile,
      runs,
      failures,
      verdict,
      confidence: Number(Math.min(0.95, runs > 0 ? failures / runs : 0).toFixed(2)),
      timeline: [],
      fix_pr: null,
      gate: null,
      status: verdict === 'unverified' ? 'unverified' : 'reproduced'
    };
  }

  return async function investigate(issue) {
    const startTime = Date.now();
    const issueNum = issue.number;
    const issueUrl = issue.html_url || issue.url;
    
    function emit(event, extra = {}) {
      const durationMs = Date.now() - startTime;
      events.emit('detective', issue, event, { durationMs, link: issueUrl, ...extra });
    }

    try {
      let state = readState(config, issueNum);
      if (state && state.verdict) {
        return { ok: true, verdict: state.verdict, caseFile: state.caseFile, resumed: true };
      }

      emit('issue_received');

      const lessons = await memory.recall(issue.title + ' ' + issue.body);
      emit('memory_recalled', { detail: `${lessons.length} lessons` });

      let caseFileObj;
      let finalState;

      await workspace.exclusive(async () => {
        await workspace.prepare();

        const reproData = await writeRepro({ issue, lessons, emit });
        const { hypotheses, testText, result } = reproData;
        const judgment = judge(result);
        const verdict = judgment.verdict;

        if (verdict === 'unverified') {
          const comment = comments.unverified(issue, { hypotheses, runs: result.runs });
          const commentUrl = await github.commentOnce(issueNum, comment.marker, comment.text);
          emit('repro_unverified', { link: commentUrl || issueUrl });
        } else {
          emit(judgment.event.name, { detail: judgment.event.detail });
        }

        const head = await workspace.head();
        const repro_test = `tests/repro/test_issue_${issueNum}.py`;
        const caseFilePath = path.join(config.casesDir, `issue-${issueNum}.json`);
        caseFileObj = buildCaseFile(issue, hypotheses, repro_test, result, verdict);

        writeJson(caseFilePath, caseFileObj);

        finalState = {
          verdict,
          head,
          testText,
          output: result.output || '',
          hypotheses,
          caseFile: caseFileObj
        };
        writeState(config, issueNum, finalState);
      });

      return { ok: true, verdict: caseFileObj.verdict, caseFile: caseFileObj };
    } catch (err) {
      try {
        const durationMs = Date.now() - startTime;
        events.emit('detective', issue, 'error', { durationMs, link: issueUrl, detail: err.message });
      } catch {
        // ignore emit errors
      }
      return { ok: false, retryable: true, error: err.message };
    }
  };
}
