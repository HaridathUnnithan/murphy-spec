# Fix 1: unfinished bugs must say why they stopped

Read this whole file first. Change only the files it names. Do not change any test or SPEC.md. Keep functions short, with no nested ternaries. Do not commit.

File: `reporter/lib/model.mjs`

1. Without a case file, an issue's title is now "Untitled issue". The `detail` of `issue_received` has the form "title: body". Use the part before the first ": ", cut to 80 characters with "…". Keep "Untitled issue" only when that text is empty too. A title from the case file still wins.
2. `adviceFor` says "The run ended before this was finished", which is false when the crew gave up on one issue and went on. For an unfinished issue, say "Not finished." If its last step is an error, add the text of that error. Otherwise add "Last step in the log: ..." with the event label.
3. In `buildProblems`, put errors with the same issue and the same `detail` into one entry at the time of the first. When there are several, add to its detail " (3 times, last at 9:05 PM)".

Check: `node --test --test-name-pattern="fix 1" reporter/test/tonight.test.mjs`, then `npm test`.
