# Step 1 of 7: text safety and formatting

Work only in the `reporter` folder of this project. Do not change SPEC.md, anything in `test`, `sample` or `prompts`, or any file that this step does not name.
Use Node 22 ES modules and only built-in modules. Keep functions short and simple. Do not commit.

Read sections 5 and 9 (`lib/clean.mjs`) of `reporter/SPEC.md` first. They are the rules for this step.

## Do this

Create `reporter/lib/clean.mjs` with `cleanText`, `cleanLink`, `html`, `raw`, `clock`, `longDate`, `duration` and `plural`.

- Match only the control characters and direction marks in section 5. U+200C and U+200D must survive.
- `html` must escape `&`, `<`, `>`, `"` and `'`. Use a small class for its result, so a plain string can never pass as safe.
- `clock` and `longDate` use `Intl.DateTimeFormat` with the time zone `Asia/Kolkata`. Turn the narrow space that Intl puts before PM into a normal space.
- Keep every regular expression linear. No nested repeats.

## Check it

Run `node --test reporter/test/step-1.test.mjs` from the project folder. Read each failure, fix the code, and run it again until everything passes. Never change a test.
