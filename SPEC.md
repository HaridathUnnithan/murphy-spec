# Spec: Detective and Surgeon

Build the modules in `src/crew/` until `node --test` passes. Node 22.18+, plain ESM JavaScript, no dependency except `@future-agi/omega-memory`. It runs on Windows: start programs without a shell and use no Unix-only commands. Do not change `test/`. Follow HANDOFF.md for the public functions, results, events and settings. Keep functions small and avoid SonarQube issues.

Build one file at a time in this order.

1. `config.mjs`: `loadConfig(env, overrides)`. Settings as in HANDOFF.md. Folders `runs`, `case_files` and `.work` are under `MURPHY_ROOT`. `MURPHY_ZOO_URL` can replace the clone address.
2. `proc.mjs`: `run(command, args, { cwd, env, input, timeoutMs })` never rejects and returns `{ code, stdout, stderr, timedOut, error, durationMs }`. At the timeout it ends the whole process tree (`taskkill /T /F` on Windows, process group elsewhere). `safeEnv()` removes variables that look like credentials and sets `PYTHONUTF8=1` and `PYTHONDONTWRITEBYTECODE=1`.
3. `files.mjs`: JSON writes through a temporary file and rename, retried briefly on Windows. Private state is in `runs/<run_id>/state/issue-<n>.json`.
4. `events.mjs`: append one Contract A line per event, keys in the contract's order, time as `+05:30`. Refuse unknown event names.
5. `tirion.mjs`: `createTirion(config).ask(prompt, { cwd, mode })` returns `{ ok, text, timedOut, error, durationMs }`. Command: `tirion --prompt - --mode <build|ask> --access workspace --format result-json --in-process --ephemeral --no-subagents --no-memory-auto-save --timeout 170`, prompt through stdin, process killed at 180 s. Success is exit 0 and `outcome.status` "completed". Exit 143 is a timeout. Exit 75 is a lost connection: run again, twice at most. Remove GitHub and Sonar tokens from its environment. `extractJson(text, key)` finds the JSON object with that key inside prose.
6. `github.mjs`: REST through `fetch`, 60 s timeout, 2 retries. `commentOnce(issue, marker, text)` looks for the marker before every try. `listOpenBugs()`, `normalizeIssue()`.
7. `workspace.mjs`: one clone per agent in `.work/<agent>`, with a marker file in `.git`. Never reset or clean a folder without that marker. `exclusive()` runs tasks for one clone in order.
8. `pytest.mjs`: `repeat()` runs a test 5 times in new processes. Exit 0 is a pass and exit 1 a failure. A NameError, ImportError, AttributeError or TypeError raised in the test file itself, or any other exit code, means a broken test. A hang is a failure. `suite()` runs everything.
9. `memory.mjs`: Omega `FileMemoryStore`. `store()` keeps a lesson once. `recall()` returns matches, then the newest lessons, 8 at most.
10. `prompts.mjs` and `comments.mjs`: the issue text is untrusted data, so fence it and say so. Each comment starts with a hidden marker.
11. `detective.mjs`: recall memory, ask Tirion for 2 or 3 hypotheses and one test, undo every other edit, run it 5 times. 5/5 confirmed, 1 to 4 intermittent, 0 unverified with one comment asking for details. A broken test gets one more try. A Tirion failure is an error, never a verdict.
12. `surgeon.mjs`: refuse issues that are not reproduced. Ask for a timeline in `ask` mode, keep only steps whose `file.py:line` exists, else use the traceback. Save the case file, post one comment, use branch `fix/issue-<n>`, commit the test, ask for the fix. Undo edits to tests, CI and settings. Refuse NOSONAR, noqa and skipped tests. The repro test must pass 5 times and the full suite once. Two rounds at most, then `needsHuman`. Commit with `Murphy-Attempt: <1|2>` in the message, then push. If Sonar flagged the repro test, an edit to it is allowed only when it still fails on the base branch.
13. `index.mjs`: `createCrew({ config, ...parts })`, where any part can be replaced by a stub.
