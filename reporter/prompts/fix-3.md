# Fix 3: the full log table is unreadable

Read this whole file first. Change only the files it names. Do not change any test or SPEC.md. Keep functions short, with no nested ternaries. Do not commit.

Files: `reporter/assets/report.css`, `reporter/lib/page.mjs`

1. `main` sets `overflow-wrap: anywhere`, and the log table inherits it. On a phone every word breaks into single letters. In the `table` rule set `overflow-wrap: break-word` and `min-width: 720px`, and delete the media query that sets the table's minimum width. The table already scrolls sideways inside `.table-scroll`.
2. Do not wrap the cells for time, agent, issue and link (`white-space: nowrap` on columns 1, 2, 3 and 6).
3. In `renderStats`, change the label "First try" to "Passed first try".

Check: `node --test --test-name-pattern="fix 3" reporter/test/tonight.test.mjs`, then `npm test`.
