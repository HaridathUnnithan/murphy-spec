# Step 2 of 5: the Gatekeeper

Read the introduction and section 2 of `src/shift/SPEC.md`. They are the rules for this step. Also read `test/shift-helpers.mjs`.

Create `src/shift/gatekeeper.mjs`. Write one short function for each numbered point. Put the 4-minute wait in a function that returns `OK`, `ERROR` or `TESTS_FAILED`. Change nothing else. Do not commit.

Check it with `node --test test/shift-gatekeeper.test.mjs`. Read each failure, fix the code, never the test, and run it again until everything passes.
