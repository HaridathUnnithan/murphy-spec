# Step 7 of 7: motion, theme button and voice

Work only in the `reporter` folder of this project. Do not change SPEC.md, anything in `test`, `sample` or `prompts`, or any file that this step does not name.
Use Node 22 ES modules and only built-in modules. Keep functions short and simple. Do not commit.

Read sections 6 (voice briefing) and 7 of `reporter/SPEC.md` first. They are the rules for this step.

## Do this

Create `reporter/assets/report.client.js`. You may add buttons and hooks in `reporter/lib/page.mjs`, but keep every id, data attribute and text.

- Start by adding the class `js` to `<html>` and applying the saved theme. Every use of `localStorage` is inside try/catch.
- Never use `innerHTML`. Never fetch anything.
- Theme button: swap `data-theme` inside `document.startViewTransition` when it exists, otherwise directly.
- Count numbers up to the value that is already in the HTML, and end on exactly that value.
- Reveal with IntersectionObserver. If it is missing, or reduced motion is on, show everything at once.
- A link to `#case-12` opens that case and scrolls to it.
- Voice: speak the `[data-say]` spans one at a time with `speechSynthesis`, highlight the current one, prefer an `en-IN` voice, then any English one. Play, pause and stop work with the keyboard. Stop when the page is left. If there is no speech support or no voice, show a short message and keep the text.
- If one feature fails, the others still work.

## Check it

Run `node --test reporter/test/step-7.test.mjs reporter/test/acceptance.test.mjs` from the project folder. Read each failure, fix the code, and run it again until everything passes. Never change a test.
