# Step 6 of 7: the design

Work only in the `reporter` folder of this project. Do not change SPEC.md, anything in `test`, `sample` or `prompts`, or any file that this step does not name.
Use Node 22 ES modules and only built-in modules. Keep functions short and simple. Do not commit.

Read sections 6 and 7 of `reporter/SPEC.md` first. They are the rules for this step.

## Do this

Rewrite `reporter/assets/report.css`. You may add classes and wrapper elements in `reporter/lib/page.mjs`, but keep every id, data attribute and text.

- Colors are CSS variables. Light is the default. Dark applies under `prefers-color-scheme: dark` unless `<html data-theme="light">`, and always under `<html data-theme="dark">`.
- Animate and transition only `transform` and `opacity`.
- Things that fade in are hidden only when `<html>` has the class `js`, so the page is complete without JavaScript. Show everything under reduced motion and in print.
- The sample banner is `position: sticky` at the top.
- Give failure and success each a readable color in both themes, always next to a shape and a word.
- The page works at 360 px wide without sideways scrolling. Wide tables scroll inside their own box. Long words and links wrap.
- Keyboard focus is clearly visible.

## Check it

Run `node --test reporter/test/step-6.test.mjs reporter/test/acceptance.test.mjs` from the project folder. Read each failure, fix the code, and run it again until everything passes. Never change a test.
