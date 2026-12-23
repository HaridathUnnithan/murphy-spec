import { readState, writeState } from './files.mjs';
import { extractJson } from './tirion.mjs';

function parseHypotheses(text) {
  const data = extractJson(text, 'hypotheses');
  return data?.hypotheses || [];
}

export function createDetective({ config, tirion, github, memory, events, workspace, pytest, prompts, comments }) {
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
      if (state && (state.status === 'reproduced' || state.status === 'unverified')) {
        return { ok: true, verdict: state.verdict, caseFile: state.caseFile, resumed: true };
      }

      emit('issue_received');

      const lessons = await memory.recall(issue.title + ' ' + issue.body);
      emit('memory_recalled', { detail: `${lessons.length} lessons` });

      let hypotheses = [];
      const repro_test = `tests/repro/test_issue_${issueNum}.py`;
      let runs = 0;
      let failures = 0;
      let verdict = 'unverified';
      let finalState = null;

      await workspace.exclusive(async () => {
        await workspace.prepare();
        
        let currentPrompt = prompts.investigate(issue, lessons);
        let tries = 0;
        let testResult;
        let hypothesesCaptured = false;

        while (tries < 2) {
          const response = await tirion.ask(currentPrompt, { mode: 'build', cwd: workspace.root });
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

          testResult = await pytest.repeat(workspace.root, repro_test, 5);
          runs = testResult.runs;
          failures = testResult.failures;

          if (testResult.broken || runs === 0) {
            if (tries === 0) {
              tries++;
              const lastOutput = (testResult.output || '').slice(-3000);
              const reason = testResult.broken ? 'The test was broken or failed to run correctly.' : 'The test did not produce any runs.';
              currentPrompt = prompts.reproAgain(issue, lessons, reason, lastOutput);
              continue;
            } else {
              throw new Error('Test is broken or missing after retry');
            }
          }
          break;
        }

        if (failures === 5) {
          verdict = 'confirmed';
          emit('repro_confirmed', { detail: 'Test failed 5/5 runs' });
        } else if (failures > 0) {
          verdict = 'intermittent';
          emit('repro_intermittent', { detail: `Test failed ${failures}/5 runs` });
        } else {
          verdict = 'unverified';
          emit('repro_unverified');
          const comment = comments.unverified(issue, { hypotheses, runs });
          await github.commentOnce(issueNum, comment.marker, comment.text);
        }

        const head = workspace.head();
        let testText = '';
        try {
          const fs = await import('node:fs');
          const path = await import('node:path');
          testText = fs.readFileSync(path.join(workspace.root, repro_test), 'utf8');
        } catch {
          // ignore if missing
        }

        const caseFilePath = require('node:path').join(config.casesDir, `issue-${issueNum}.json`);
        const caseFileObj = {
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

        const { writeJson } = await import('./files.mjs');
        writeJson(caseFilePath, caseFileObj);

        finalState = {
          verdict,
          head,
          testText,
          output: testResult?.output || '',
          hypotheses,
          caseFile: caseFilePath
        };
        writeState(config, issueNum, finalState);
      });

      return { ok: true, verdict, caseFile: finalState.caseFile };
    } catch (err) {
      const durationMs = Date.now() - startTime;
      events.emit('detective', issue, 'error', { durationMs, link: issueUrl, detail: err.message });
      return { ok: false, retryable: true, error: err.message };
    }
  };
}
