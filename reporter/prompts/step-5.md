# Step 5 of 7: the page and the command

Work only in the `reporter` folder of this project. Do not change SPEC.md, anything in `test`, `sample` or `prompts`, or any file that this step does not name.
Use Node 22 ES modules and only built-in modules. Keep functions short and simple. Do not commit.

Read sections 1, 3, 5, 6 and 9 of `reporter/SPEC.md` first. They are the rules for this step.

## Do this

Create `reporter/lib/page.mjs` with `renderPage`, `reporter/generate.mjs` with the command and `generateReport(options)`, and a tiny `reporter/assets/report.css`.

- Plain, correct HTML comes first. Design is the next step. The CSS file needs only one `@media (prefers-reduced-motion: reduce)` block for now.
- Build all HTML with the `html` tag. Use `raw` only for the CSS and script files of this project.
- `generate.mjs` reads `assets/report.css`, `assets/report.client.js` (skip it if it does not exist yet) and the three `.woff2` files in `assets/fonts`, and puts them into the page. Fonts become base64 `@font-face` rules named Playfair Display, Inter and JetBrains Mono, with `font-weight: 100 900`.
- Content-Security-Policy: `default-src 'none'; style-src 'unsafe-inline'; font-src data:; script-src` followed by the sha256 hash of each inline script. The page has no inline event handlers.
- Find the reporter folder from `import.meta.url`, so it works from any folder and on Windows. Run the command only when the file is started directly (compare with `pathToFileURL(process.argv[1]).href`).
- On a wrong option or a missing run, print one line to stderr and set exit code 1. No stack trace.
- Give every timeline bar and card the classes and data attributes the later steps need, and note them in a comment at the top of `page.mjs`.

## Check it

Run `node --test reporter/test/acceptance.test.mjs` from the project folder. Read each failure, fix the code, and run it again until everything passes. Never change a test.
