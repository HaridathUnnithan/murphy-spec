# Step 1 of 5: SonarQube answers

Read the introduction and section 1 of `src/shift/SPEC.md`. They are the rules for this step.

Create `src/shift/sonar.mjs`. Use one private `get(path, query)` for all requests, with `URLSearchParams` for the query. Change nothing else. Do not commit.

Check it with `node --test test/shift-sonar.test.mjs`. Read each failure, fix the code, never the test, and run it again until everything passes.
