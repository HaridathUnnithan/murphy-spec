# Step 5 of 5: starting it

Read the introduction and section 5 of `src/shift/SPEC.md`. They are the rules for this step. Also read `src/crew/index.mjs` and `src/crew/events.mjs`.

Create `src/shift/main.mjs` and `src/shift/shift.mjs`, and make the two small edits. Use `createCrew`, `loadConfig` and `createEvents` from `src/crew`. Change nothing else. Do not commit.

Check it with `node --test test/shift-start.test.mjs`. Read each failure, fix the code, never the test, and run it again until everything passes.
