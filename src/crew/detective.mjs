import fs from 'node:fs';
import path from 'node:path';
import { readState, writeState, writeJson } from './files.mjs';
import { extractJson } from './tirion.mjs';

function parseHypotheses(text) {
  const data = extractJson(text, 'hypotheses');
  return data?.hypotheses || [];
}

function describeLessons(lessons) {
  if (lessons.length === 0) return '0 lessons';
  const count = lessons.length === 1 ? '1 lesson' : `${lessons.length} lessons`;
  return `${count}: ${lessons.join(' | ')}`;
}

export function createDetective({ config, tirion, github, memory, events, workspace, pytest, prompts, comments }) {
  async function writeRepro({ issue, lessons, emit }) {
    const issueNum = issue.number;
    const repro_test = `tests/repro/test_issue_${issueNum}.py`;
    let hypotheses = [];

    async function askOnce(prompt, output = '') {
      const response = await workspace.withoutCommits(() => tirion.ask(prompt, { mode: 'build', cwd: workspace.root }));
      if (response.unavailable) throw new Error(response.error || 'Tirion failed');

      const parsed = parseHypotheses(response.text);
      if (parsed.length > 0) hypotheses = parsed;

      const changed = await workspace.changedFiles();
      const otherEdits = changed.filter(f => f !== repro_test);
      if (otherEdits.length > 0) await workspace.undo(otherEdits);

      if (!fs.existsSync(path.join(workspace.root, repro_test))) {
        return { hypotheses, testText: '', result: null, problem: `You did not write ${repro_test}.` };
      }

      const testText = fs.readFileSync(path.join(workspace.root, repro_test), 'utf8');
      const testResult = await pytest.repeat(workspace.root, repro_test, config.runs ?? 5);

      if (testResult.broken || testResult.runs === 0) {
        const reason = testResult.broken ? 'The test was broken or failed to run correctly.' : 'The test did not produce any runs.';
        return { hypotheses, testText, result: testResult, problem: reason };
      }

      return { hypotheses, testText, result: testResult, problem: undefined };
    }

    const attempt1 = await askOnce(prompts.investigate(issue, lessons));
    if (!attempt1.problem) {
      emit('hypotheses_ready', { detail: `${hypotheses.length} hypotheses` });
      emit('repro_test_written', { detail: repro_test });
      return { hypotheses: attempt1.hypotheses, testText: attempt1.testText, result: attempt1.result };
    }

    const attempt2 = await askOnce(prompts.reproAgain(issue, lessons, attempt1.problem, (attempt1.result?.output ?? '').slice(-3000)));
    if (!attempt2.problem) {
      emit('hypotheses_ready', { detail: `${hypotheses.length} hypotheses` });
      emit('repro_test_written', { detail: repro_test });
      return { hypotheses: attempt2.hypotheses, testText: attempt2.testText, result: attempt2.result };
    }

    // Waiting does not help here, so the issue goes to a person and the crew goes on.
    throw Object.assign(new Error(`No usable repro test: ${attempt2.problem}`), { needsHuman: true });
  }

  function judge(result) {
    const { runs, failures } = result;
    if (runs > 0 && failures === runs) return { verdict: 'confirmed', event: { name: 'repro_confirmed', detail: `Test failed ${runs}/${runs} runs` } };
    if (failures > 0) return { verdict: 'intermittent', event: { name: 'repro_intermittent', detail: `Test failed ${failures}/${runs} runs` } };
    return { verdict: 'unverified', event: { name: 'repro_unverified', detail: `Test failed 0/${runs} runs` } };
  }

  function buildCaseFile(issue, hypotheses, result, verdict) {
    const issueNum = issue.number;
    const runs = result.runs;
    const failures = result.failures;
    const repro_test = `tests/repro/test_issue_${issueNum}.py`;
    return {
      issue: issueNum,
      title: issue.title,
      hypotheses,
      repro_test,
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
      const state = readState(config, issueNum);
      if (state && state.verdict) {
        return { ok: true, verdict: state.verdict, caseFile: state.caseFile, resumed: true };
      }

      const reportText = `${issue.title}: ${issue.body ?? ""}`.replace(/\s+/g, ' ').trim().slice(0, 500);
      emit('issue_received', { detail: reportText });

      const lessons = await memory.recall(issue.title + ' ' + issue.body).catch(() => []);
      emit('memory_recalled', { detail: describeLessons(lessons) });

      let caseFileObj;
      let finalState;

      await workspace.exclusive(async () => {
        await workspace.prepare();

        const reproData = await writeRepro({ issue, lessons, emit });
        const { hypotheses, testText, result } = reproData;
        const judgment = judge(result);
        const verdict = judgment.verdict;
        const repro_test = `tests/repro/test_issue_${issueNum}.py`;

        if (verdict === 'unverified') {
          const comment = comments.unverified(issue, { hypotheses, runs: result.runs });
          const { url } = await github.commentOnce(issueNum, comment.marker, comment.text);
          emit('repro_unverified', { detail: judgment.event.detail, link: url ?? issueUrl });
        } else {
          emit(judgment.event.name, { detail: judgment.event.detail });
        }

        const head = await workspace.head();
        const caseFilePath = path.join(config.casesDir, `issue-${issueNum}.json`);
        caseFileObj = buildCaseFile(issue, hypotheses, result, verdict);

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
      const needsHuman = err.needsHuman === true;
      return { ok: false, needsHuman, retryable: !needsHuman, error: err.message };
    }
  };
}
