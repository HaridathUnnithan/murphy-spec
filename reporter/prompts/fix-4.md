# Fix 4: show which lessons were recalled

Read this whole file first. Change only the files it names. Do not change any test or SPEC.md. Keep functions short, with no nested ternaries. Do not commit.

Files: `src/crew/detective.mjs`, `reporter/lib/page.mjs`

1. In `detective.mjs`, `memory_recalled` logs only a number, such as "2 lessons". Add the lessons after it: "2 lessons: first lesson | second lesson". Write "0 lessons" when there are none and "1 lesson: ..." for one.
2. In `renderLessons`, add a short list with the heading "Recalled before work started". For each issue, take the last `memory_recalled` event from `issue.events` and show "#2: " and its `detail`. Skip an issue whose detail is empty or starts with "0 ". Leave the list out when nothing is left.
3. Whenever first tries are shown, also show "This is a small sample and no proof that the memory caused it." Today it appears only next to the before and after numbers. Show it once.
4. Never write that a lesson caused, helped or led to a pass.

Check: `node --test --test-name-pattern="fix 4" reporter/test/tonight.test.mjs`, then `npm test`.
