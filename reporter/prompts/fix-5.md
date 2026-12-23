# Fix 5: the log must name every bug and every failed step

Read this whole file first. Change only `src/shift/night.mjs`. Do not change any test or SPEC.md. Keep functions short, with no nested ternaries. Do not commit.

The morning report reads only the log. Two things never reach it.

1. A bug that is still waiting when the night ends is not in the log, so the report counts too few bugs. In `run()`, after the loop has ended and before the last `report()`, call a new function `logUntouched()` inside its own try/catch with `logError`. For each issue from `openIssues()` whose number is on no line of `config.eventsFile`, call `crew.events.emit('runner', issue, 'issue_received', { detail, link: issue.url })`. `detail` is `title: body` with all white space as single spaces, 500 characters at most. Skip damaged lines with the existing `parseLine`. The file may be missing.
2. When the Gatekeeper step throws, for example because SonarQube never answers, the reason is lost. In `handlers.gatekeeper`, put both calls in one try block and `await` them. In the catch, call `crew.events.emit('gatekeeper', issue, 'error', { attempt, detail: message })`, then throw the same error again, so the retries stay as they are.

Check: `node --test test/shift-honest.test.mjs`, then `npm test`.
