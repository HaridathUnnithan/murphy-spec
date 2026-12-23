# investigate() and fix(): how to call them

```js
import { createCrew } from './src/crew/index.mjs';
const crew = createCrew();                       // settings come from environment variables
const found = await crew.investigate(issue);     // Detective
const fixed = await crew.fix(issue);             // Surgeon, first attempt
const again = await crew.fix(issue, sonarErrors) // Surgeon, after a failed Quality Gate
```

`issue` is a GitHub API issue, or `{ number, title, body, url }`. Both functions return a result and do not throw. If your Omega step should retry, throw when `retryable` is true.

## Results

| Call | Result | What to do next |
|---|---|---|
| investigate | `{ ok: true, verdict: 'confirmed' or 'intermittent', caseFile }` | call `fix` |
| investigate | `{ ok: true, verdict: 'unverified', caseFile }` | stop; the comment asking for details is posted |
| investigate | `{ ok: false, retryable: true, error }` | try again later, for example when Tirion or Wi-Fi was down |
| fix | `{ ok: true, branch, commit, attempt, caseFile }` | open or update the pull request |
| fix | `{ ok: false, needsHuman: true, error }` | add the `needs-human` label and log `needs_human` |
| fix | `{ ok: false, retryable: true, error }` | try again later |

Calling either one again is safe. Finished work comes back with `resumed: true` and no second comment, branch or commit.

## When a result is `retryable`

1. Pause the whole crew, not just this issue: the next issue would hit the same quota or connection problem.
2. Try the same issue again after 15 minutes, then after 60 more. Three tries in total.
3. After the third failure, leave the issue unfinished and go on to the next one. Do not label it `needs-human`.
4. Never end the run. Keep the loop alive and log `idle_check` every 15 minutes while you wait.

A per-minute limit clears within the first wait. The daily Gemini limit does not come back until 1:30 PM IST the next day, so once it is used up, only steps without a model can still run tonight.

## Who does what

- These functions log: `issue_received`, `memory_recalled`, `hypotheses_ready`, `repro_test_written`, `repro_confirmed`, `repro_intermittent`, `repro_unverified`, `case_posted`, `fix_started`, `retried`, `fix_done`, `error`.
- The Gatekeeper and runner log everything else, including `resumed` after every restart. Use `crew.events.emit(agent, issue, event, { attempt, durationMs, detail, link })`.
- The Gatekeeper fills `fix_pr`, `gate` and `status` in the case file. Until then `status` is `reproduced` or `unverified`. Later values: `merged`, `needs-human`.
- `sonarErrors` can be the `issues` array from SonarQube's `/api/issues/search`, unchanged.
- Store a lesson with `await crew.memory.store('python:S5754: catch a specific exception', ['sonar', 'python:S5754'])`. The next prompts include it.
- `crew.github.listOpenBugs()` gives the open issues labelled `bug`, oldest first.

## Model requests on the free key

One issue uses 3 Tirion runs when all goes well and 7 at worst, counting the Sonar retry. With 12 requests per run that is at most 84 per issue, or 420 for 5 issues, out of a reported 500 a day. Tries repeated after an error come on top. Use plain code, not a model, for polling, waiting and heartbeats in the Omega steps.

## Timing

A normal call should take a few minutes. The hard limits add up to about 23 minutes for `investigate` and 50 for `fix`. If you set `recoverStaleAfterMs`, a lease or a step timeout, make it longer than 50 minutes or keep a heartbeat running, or Omega will start the same work twice. Run one process per agent.

## Starting it

Start `npm run shift` from the Claude app's Terminal panel or a normal PowerShell window. Tirion fails when it is started from the Claude app's own shell. So far only the Terminal panel has been tested.

## Settings

| Variable | Meaning |
|---|---|
| `MURPHY_ZOO_REPO` | `owner/bug-zoo` (required) |
| `MURPHY_RUN_ID` | set it once, for example `night-2026-12-23`, and keep it after a restart |
| `GITHUB_TOKEN` | needs Issues and Contents write on bug-zoo. Without it, `gh auth token` is used |
| `MURPHY_PYTHON` | Python that has pytest and the bug-zoo requirements installed |
| `MURPHY_TIRION` | full path of tirion.exe, if it is not on PATH |
| `GEMINI_API_KEY` | needed by Tirion's `google` profile. Tirion gets it, the tests it writes do not |
| `MURPHY_TIRION_MAX_REQUESTS` | model requests allowed per Tirion run, 25 by default. Set it to `12` tonight for the free Gemini key |
| `MURPHY_TIRION_PROFILE`, `MURPHY_TIRION_MODEL` | only to override the model chosen in Tirion |

Git must be able to push to bug-zoo without asking, and `user.name` and `user.email` must be set. Add `.work/` to `.gitignore`, and keep `runs/*/state/` out of commits.
