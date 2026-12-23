# Fix 2: a stopped or silent crew must be shown

Read this whole file first. Change only the files it names. Do not change any test or SPEC.md. Keep functions short, with no nested ternaries. Do not commit.

Files: `reporter/lib/model.mjs`, `reporter/lib/text.mjs`, `reporter/lib/page.mjs`

1. `headline` says "The log of this night is empty" whenever there are no issues, even if the log has heartbeats and errors. Say that only when `model.events` is empty. With events but no issues, say "No issue came in." and, if errors were logged, how many. Do the same for "The log is empty." in `renderNightTimeline`: with events but no issues, say "No issue came in."
2. In `buildProblems`, a silence is hidden when it only touches an outage, so two silent hours after a restart are never shown. Hide it only when the whole gap lies inside the outage: `o.start <= earlier` and `(o.end ?? Infinity) >= later`.
3. `renderCrashResume` says "The crew ran through without a restart", which is wrong if the crew died and never came back. Say "The log shows no restart." instead. Always end the section with "The last line in the log is from 5:05 PM.", using `model.end`. Leave that sentence out when `model.end` is null.

Check: `node --test --test-name-pattern="fix 2" reporter/test/tonight.test.mjs`, then `npm test`.
