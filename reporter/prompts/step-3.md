# Step 3 of 7: working out the facts

Work only in the `reporter` folder of this project. Do not change SPEC.md, anything in `test`, `sample` or `prompts`, or any file that this step does not name.
Use Node 22 ES modules and only built-in modules. Keep functions short and simple. Do not commit.

Read sections 2, 3, 4 and 9 (`lib/model.mjs`) of `reporter/SPEC.md` first. They are the rules for this step.

## Do this

Create `reporter/lib/model.mjs` with `buildModel`, `eventLabel` and `adviceFor`. It does no file access and never changes its input.

- The log decides what happened. A case file only adds the title, hypotheses, timeline and test counts.
- An issue exists only if the log mentions it.
- If a case file is missing, read the counts from a `detail` such as "Test failed 5/5 runs".
- `inFlight` lists the issues that had started but had no outcome yet when the outage began, with their final outcome.
- `repeats` covers an issue with two different pull request links, or with `case_posted` or `merged` more than once. Write "#1 has 2 different pull requests".
- Notes about a case file that disagrees with the log, or that the log never mentions, contain `#` and the issue number.

## Check it

Run `node --test reporter/test/step-3.test.mjs` from the project folder. Read each failure, fix the code, and run it again until everything passes. Never change a test.
