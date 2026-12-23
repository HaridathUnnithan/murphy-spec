# Spec: the shift loop and the Gatekeeper

`npm run shift` runs the crew for one night. Everything here is plain code: **no model calls**.

Build the files in `src/shift/`, one step at a time. Each step has its own test. If this text and a test disagree, the test wins.
Rules: Node 22.18 or later, ES modules, Windows and Linux. The only package is `@future-agi/omega-core`. Keep functions short and simple, use no nested ternaries, and never start a program by a bare name such as `'git'`. Do not change `test/`, `reporter/` or other files in `src/crew/`, except where step 5 says so. `sleep(ms)` and `now()` are always passed in, because the tests use a fake clock.

`config` is the object from `src/crew/config.mjs` plus `sonarProject`, `sonarToken` and `hours`. An `issue` is `{ number, title, body, url }`.

## 1. `sonar.mjs`

`createSonar(config, { fetchImpl = fetch, sleep })` returns `{ gate, violations, link }`. The site is `https://sonarcloud.io`.

Every request is a GET with `signal: AbortSignal.timeout(60_000)`. With `config.sonarToken`, send the header `Authorization: Bearer <token>`. Without one, send no such header. Try 3 times in all, 1 second apart, when the request throws or `response.ok` is false. Then throw. The message for a bad answer contains its status number.

- `gate(pullNumber)`: `/api/project_pull_requests/list?project=<sonarProject>`. In `pullRequests`, find the entry whose `key` equals the number, compared as strings. Return `{ status: entry.status?.qualityGateStatus, sha: entry.commit?.sha }`, or `undefined` when there is no entry.
- `violations(pullNumber)`: a list of `{ rule, component, line, message }`, 10 at most, **never empty**.
  1. `/api/issues/search` with `componentKeys`, `pullRequest`, `resolved=false`, `ps=100` gives `issues` with these four fields.
  2. `/api/hotspots/search` with `projectKey`, `pullRequest`, `status=TO_REVIEW`, `ps=100` gives `hotspots`. The rule is `ruleKey`, or `security-hotspot:<securityCategory>` without one. Issues come first, then hotspots. A missing `line` becomes 1.
  3. Only if both are empty: `/api/qualitygates/project_status` with `projectKey` and `pullRequest`. Each entry of `projectStatus.conditions` with status `ERROR` becomes `{ rule: 'quality-gate', component: '', line: 1, message: 'Quality Gate condition <metricKey> is <actualValue>, the limit is <errorThreshold>' }`.
  4. If that is empty too: one entry with rule `quality-gate` and the message `The Quality Gate failed without naming a rule`.
- `link(pullNumber)`: `https://sonarcloud.io/summary/new_code?id=<project>&pullRequest=<number>`.

## 2. `gatekeeper.mjs`

`createGatekeeper({ config, github, sonar, memory, events, sleep })` returns `{ check, handOver }`.

`github.request(route, { method, body })` never throws. It gives `{ ok, status, data, error }`. Routes start after `/repos/<owner>/<repo>`, and `''` is the repo itself. `body` is a JSON string. Write a helper `call(route, options)` that returns `data` and throws `error` when `ok` is false.

**A crash can happen between any two lines, and the step then runs again.** So look before creating, and log through `logOnce(issue, event, attempt, detail, link)`. It reads `config.eventsFile` (one JSON object per line, skip damaged lines, the file may be missing) and does nothing when a line with the same issue number, event, attempt and detail is there. Otherwise it calls `events.emit('gatekeeper', issue, event, { attempt, detail, link })`.

`updateCase(issue, changes)` merges `changes` into `<config.casesDir>/issue-<n>.json`, using `readJson` and `writeJson` from `../crew/files.mjs`. The file may be missing.

`learn(issue, attempt, lesson, tags)` awaits `memory.store(lesson, tags)`, then `logOnce` `memory_stored` with the lesson as detail. When storing fails, emit `error` and go on.

`check(issue, fixed, attempt)`, where `fixed` is `{ branch, commit }`:

1. **Pull request.** GET `/pulls?head=<owner>:<branch>&state=all&per_page=100` (encode the value of `head`). Use the entry that has `state` `open` or a `merged_at`. Otherwise POST `/pulls` with `title` `Fix #<n>: <title>`, `head` the branch, `base` the repo's `default_branch`, and a `body` that starts with `Fixes #<n>`. `logOnce` `pr_opened` with detail `Pull request #<number>` and its `html_url`. For an existing pull request, log it with attempt 1.
2. If it has a `merged_at`, go to step 6.
3. **Wait for the gate.** Ask at once, then every 15 seconds, 17 times in all, which is 4 minutes. Only `OK` and `ERROR` are answers. They count only when the analysis belongs to this commit: `gate.sha === fixed.commit`, or a fresh GET `/pulls/<number>` shows `head.sha === fixed.commit` and `merge_commit_sha === gate.sha`. The old result stays visible after a second push, so never skip this check. While there is no answer, GET `/commits/<commit>/check-runs?per_page=100`: a run with `app.slug` `github-actions` and `conclusion` `failure` means the tests failed. An error during one try counts as "no answer yet". After the last try, throw an error that contains `4 minutes`.
4. **Tests failed:** `handOver` at once. **`ERROR`:** get `sonar.violations(number)`, `updateCase` with `fix_pr` and `gate: 'failed'`, `logOnce` `gate_failed` with all `<rule>: <message>` joined by `; ` (500 characters at most) and `sonar.link(number)`. `learn` each violation as `<rule>: <message>` with tags `['sonar', rule]`. On attempt 1 return `{ outcome: 'retry', violations }`. On attempt 2 `handOver` with a reason that names the violations.
5. **`OK`:** `logOnce` `gate_passed` with `sonar.link(number)`. Merge with PUT `/pulls/<number>/merge` and body `{ sha: fixed.commit, merge_method: 'squash' }`. When it is refused, GET the pull request: `merged` true means it worked. Otherwise wait 5 seconds and try again, 3 tries in all. After that, status 405 or 409 means `handOver`, and anything else is thrown.
6. **Merged:** `updateCase` with `fix_pr`, `gate: 'passed'`, `status: 'merged'`. `logOnce` `merged` with the pull request's link. `learn` `The fix for "<title>" passed the Quality Gate on attempt <n>` with tags `['success']`. Return `{ outcome: 'merged' }`.

`handOver(issue, attempt, reason, changes = {})`: POST `/issues/<n>/labels` with `{ labels: ['needs-human'] }`, then `updateCase` with `changes` and `status: 'needs-human'`, then `logOnce` `needs_human`. Its detail is the reason with all white space turned into single spaces, 500 characters at most. Return `{ outcome: 'needs-human' }`.

## 3. `durable.mjs`

`createDurable({ config, handlers, sleep, isOver = () => false, now = Date.now, pollIntervalMs = 1000 })` returns `{ open, step, runOnce, knownIssues, dispatchedCount }`. Every step of the night is one Omega durable run, so finished steps survive a crash.

From `@future-agi/omega-core`, tested with 1.9.0:

- `new FileDurableRunStore(file)`, file `<config.stateDir>/omega-runs.json`. `store.list()` gives all records, `store.get(id)` one.
- A provider can run our own code instead of a model: `{ id: 'murphy-plain-code', supports: ['text'], billing: 'free', async generate(request) { ... return { content: '<text>' } } }`. The input is the `content` of the last message with `role` `user`, and `request.agent.id` is the agent. It calls `handlers[agentId](JSON.parse(content))` and returns the result, or `{}`, as JSON. When the handler throws, let it throw: the run is then `failed`.
- `new OmegaRuntime({ providers: new ProviderRegistry().register(provider) })`
- `new DurableRunController({ runtime, store })`. `controller.submit(agent, { input }, { metadata: { key } })` returns a record. `agent` is `{ id, name, instructions, model: 'murphy-plain-code', tools: [] }`.
- `new DurableRunWorker({ controller, workerId: 'murphy-shift', maxRuns: 1, pollIntervalMs, idleTimeoutMs: 60_000, recoverStaleAfterMs: config.recoverStaleAfterMs ?? 30_000 })`. `await worker.run()` runs one waiting run. It also picks up a run that a killed process left behind.
- A record has `id`, `status` (`queued`, `running`, `succeeded`, `failed`, `cancelled`), `metadata.key`, `input.input`, `output.content`, `endedAt` and `error`.

The functions:

- `open()`: try `store.list()`. If it throws, rename the file to `omega-runs.json.damaged-<time>` and go on with an empty store.
- `step(agent, issue, attempt, extra = {})`: the key is `<agent>/<issue.number>/<attempt>`. Repeat:
  1. Take the records with this key. If one succeeded, return its parsed output **without running anything**.
  2. After 3 failed records, return `{ halted: 'gave-up' }`.
  3. After 1 failed record, sleep until 15 minutes after its `endedAt`. After 2, until 60 minutes after the latest one. When the latest error starts with `No usable repro test`, only this issue is stuck, so sleep 1 minute instead.
  4. If `isOver()`, return `{ halted: 'night-over' }`.
  5. Use the record that is still queued or running, or submit a new one with the input `JSON.stringify({ issue, attempt, ...extra })`. Then call `worker.run()` until `store.get(id)` is succeeded, failed or cancelled.
- `runOnce(agent)`: submit a new run with the key `<agent>/<now()>` and the input `{}`, run it the same way and return its record. It does not look at `isOver()` and does not try again.
- `knownIssues()`: the `issue` from the input of every record whose key starts with `detective/`.
- `dispatchedCount()`: how many runs this process has finished.

## 4. `night.mjs`

`createNight({ config, crew, gatekeeper, report, sleep, now = Date.now, ...options })` returns `{ run }`. `crew` has `investigate(issue)`, `fix(issue, sonarErrors)`, `events` and `github`. `options` may hold `pollIntervalMs`, which goes to `createDurable`.

**Handlers** for `createDurable`:

- `detective({ issue })`: `crew.investigate(issue)`, returns `{ verdict }`.
- `surgeon({ issue, sonarErrors })`: `crew.fix(issue, sonarErrors)`, returns `{ branch, commit, needsHuman, error }`.
- For both: when the result is not `ok` and not `needsHuman`, throw its `error`, so that `step()` tries again later.
- `gatekeeper({ issue, attempt, fixed })`: `gatekeeper.handOver(issue, attempt, fixed.error)` when `fixed.needsHuman`, else `gatekeeper.check(issue, fixed, attempt)`.
- `reporter()`: `report()`.

**`run()`**

1. `<config.stateDir>/night.json` holds `{ startedAt, endsAt }`. If it is missing, write it with `endsAt` = now + `config.hours` hours and emit `idle_check` with detail `Shift started`. If it is there, keep its times and emit `resumed` with a detail that names the last logged event that has an issue. Runner events use the agent `runner` and issue `null`.
2. `await durable.open()`.
3. Emit `idle_check` every 15 minutes with `setInterval`. The detail says what is going on, such as `Working on #12: surgeon` or `Waiting for new issues`. An error in it must not escape.
4. Until the end time: handle the issues, then sleep 60 seconds. No sleep goes past the end time.
5. At the end, write the report. If a step is still running 15 minutes after the end time, write the report anyway: `await Promise.race([loop(), sleep(endsAt + 15 minutes - now())])`. Clear the interval.

**Which issues:** `crew.github.listOpenBugs()` together with `durable.knownIssues()`, each number once, the known version first, sorted by number. A merge closes its issue, so an unfinished one may not be open any more. When GitHub fails, log the error and go on with the known ones.

**One issue:** step `detective`, attempt 1. Stop when `halted` or `unverified`. Then for attempt 1 and 2: step `surgeon` with `{ sonarErrors }` (empty on attempt 1), stop when `halted`. Step `gatekeeper` with `{ fixed }`. Go on to attempt 2 only when `outcome` is `retry`, with its `violations` as `sonarErrors`.

After each issue for which `dispatchedCount()` grew, write the report with `durable.runOnce('reporter')`. A failed report is logged, nothing more.

**Nothing ends the night.** Catch errors for each issue and for each round, and emit `error` with agent `runner`. Do not log the same message twice in a row.

## 5. `main.mjs`, `shift.mjs` and two small edits

**`main.mjs`** wires the real parts, in this order:

1. When `MURPHY_ZOO_REPO`, `MURPHY_RUN_ID` or `MURPHY_SONAR_PROJECT` is missing, print the missing names to stderr and exit with 2.
2. Listen on `127.0.0.1`, port `MURPHY_PORT` or 47123, with `node:net`. When that fails, print that a shift is `already running` and exit with 2. The port is free again as soon as a process ends, so a crash never leaves a lock behind.
3. `loadConfig(process.env, { sonarProject, sonarToken: SONAR_TOKEN or '', hours: MURPHY_HOURS or 6 })`, `createEvents` wrapped so that each event is also printed as one line, `createCrew({ config, events })`, `createSonar`, `createGatekeeper`, `createNight`. The report is `generateReport({ run: config.runId, root: config.root })` from `reporter/generate.mjs`. `sleep` uses `node:timers/promises`, and never less than 0 or more than 2,000,000,000 ms.
4. `await night.run()`, then `process.exit(0)`.

**`shift.mjs`** keeps `main.mjs` alive. Start `process.execPath` with `main.mjs` (or the file in `MURPHY_MAIN`) and `stdio: 'inherit'`. When it exits with 0 or 2, exit with the same code. On anything else, emit `crashed` (agent `runner`, issue `null`), wait `MURPHY_RESTART_MS` or 10 seconds, and start it again.

**`src/crew/github.mjs`:** add `request` to the object that `createGitHub` returns.

**`package.json`:** script `"shift": "node --env-file-if-exists=.env src/shift/shift.mjs"`, and `@future-agi/omega-core` `1.9.0` in `dependencies`.
