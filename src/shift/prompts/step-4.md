# Step 4 of 5: the night

Read the introduction and section 4 of `src/shift/SPEC.md`. They are the rules for this step. Also read `src/shift/durable.mjs`.

Create `src/shift/night.mjs`. Use `createDurable` from `./durable.mjs`. Change nothing else. Do not commit.

Check it with `node --test test/shift-night.test.mjs`. Read each failure, fix the code, never the test, and run it again until everything passes.
