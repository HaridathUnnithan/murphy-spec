# Step 2 of 7: reading the logs

Work only in the `reporter` folder of this project. Do not change SPEC.md, anything in `test`, `sample` or `prompts`, or any file that this step does not name.
Use Node 22 ES modules and only built-in modules. Keep functions short and simple. Do not commit.

Read sections 2, 3 and 9 (`lib/read.mjs`) of `reporter/SPEC.md` first. They are the rules for this step.

## Do this

Create `reporter/lib/read.mjs` with `parseEvents`, `readEvents` and `readCases`. Use `cleanText`, `cleanLink` and `plural` from `./clean.mjs` for every text and link.

- Nothing here may throw because of bad data. Skip it and add a note.
- For a line that is not valid JSON, split it where a new record starts (`{"ts":`, `{"run_id":`, `{"agent":` or `{"event":`), parse each piece, and keep the good ones. Count the whole line once as damaged.
- Remove a byte-order mark and NUL characters before splitting into lines.
- Sample lines and sample case files are left out unless `sample` is true.
- The note about damaged lines must contain the number of lines. The note about a broken case file must contain its file name.

## Check it

Run `node --test reporter/test/step-2.test.mjs` from the project folder. Read each failure, fix the code, and run it again until everything passes. Never change a test.
