# Morning report: build spec

One Node script turns a night's logs into `morning-report.html` and a chat summary.
`test/acceptance.test.mjs` checks the behaviour below. If the two disagree, the test wins.

Rules for the code: Node 22.18 or later, ES modules, no npm packages, no framework, works on Windows.
Keep functions short (Sonar complexity limit 15), no nested ternaries, no nested template strings.

## 1. How it is called

```
node reporter/generate.mjs --run night-2026-12-23
node reporter/generate.mjs --sample
```

| Option | Default |
|---|---|
| `--run <id>` | required, unless `--sample` |
| `--runs-dir` | `runs` |
| `--cases-dir` | `case_files` |
| `--out` | `morning-report.html` (`sample-report.html` with `--sample`) |
| `--summary` | `morning-summary.txt` (`sample-summary.txt` with `--sample`) |

- Also export `generateReport(options)` from `reporter/generate.mjs`, so the Reporter agent can call it. Importing the file must not run it.
- Exit 0 when a report was written. Exit 1 with a one-line reason when the run's `events.jsonl` does not exist or `--run` is missing. In that case write nothing and leave any older report as it is.
- Write to a temporary file, then rename it, so a crash never leaves half a report.

## 2. Reading the data

Inputs are `runs/<run_id>/events.jsonl` (Contract A) and `case_files/issue-<n>.json` (Contract B). Never change either format.
**Bad data never stops the report.** Skip what can't be used and say so in a "Notes about the data" list (`<section id="data-notes">`).

- Accept a UTF-8 byte-order mark, Windows line ends, blank lines and NUL bytes.
- A crash can cut a line short, and the resumed run then writes on the same line. Keep the complete record and count the line as damaged.
- Leave out exact copies of a line. Leave out lines whose `run_id` is a different run. Note both.
- `issue` may be `12`, `"12"` or null. A line without a text `event` is damaged.
- Sort by `ts`. An event without a usable `ts` keeps its place after the line before it. Read a time without an offset as IST.
- Unknown event names are shown as they are.
- A missing `case_files` folder, a missing case file or a broken one: build that case from the log.
- A case file for an issue the log never mentions is left out and noted. It is probably from a smoke test.
- An empty log still gives a report, which says that the log is empty.

## 3. Sample data can never look real

- `--sample` reads only `reporter/sample/`. It refuses `--run`, `--runs-dir` and `--cases-dir` (exit 1), and it refuses an `--out` or `--summary` file whose name starts with `morning-` (exit 1).
- A sample report has `<html data-sample="true">`, a title that starts with `SAMPLE`, a banner that stays on screen saying "Sample data. None of this happened.", the same words in the voice briefing, and a summary whose first line starts with `SAMPLE DATA`.
- A real run refuses a run id that contains "sample" (exit 1). It leaves out any line whose `run_id` contains "sample" and any case file whose title starts with `[SAMPLE]`, and notes both.
- No placeholder text or example numbers in the code.

## 4. What the facts mean

The log decides what happened. Case files only explain it.

| Fact | Rule |
|---|---|
| Outcome of an issue | The last of `merged` → merged, `needs_human` → needs-human, `repro_unverified` → unverified. None of them → unfinished |
| Proven | The last repro event is `repro_confirmed` or `repro_intermittent` |
| Passed first try | The issue's first gate event is `gate_passed`. Shown as passed/total over issues that reached the gate |
| Lessons | `memory_stored` events with different `detail` text |
| Needs you | needs-human, then unverified, then unfinished |
| Time down | From `crashed` (or, if a pulled plug left no such line, the last event before) to `resumed` |
| Silence | More than 20 minutes between two events, outside a known outage. A heartbeat is due every 15 |

If a case file says merged, or says the gate passed, and the log does not, follow the log and add a note.

## 5. Safety

Issue text comes from strangers on GitHub, and the report is committed to a public repo.

- Escape every value put into HTML. Best done with one template tag that escapes by default.
- Link only to `https:` addresses without a login in them. Show anything else as plain text or not at all.
- Remove hidden control characters and text-direction overrides (U+202A to U+202E, U+2066 to U+2069). Keep U+200C and U+200D, which Malayalam needs.
- Replace tokens with `[hidden]`: GitHub (`ghp_`, `gho_`, `ghs_`, `github_pat_`), Sonar (`sqa_`, `sqp_`, `squ_`), Google (`AIza`), `sk-`, Discord and Slack webhook addresses. Shorten `C:\Users\<name>` to `~`.
- One self-contained file that loads nothing from the network. Fonts go in as base64 from `assets/fonts/`. Add a `Content-Security-Policy` meta tag with `default-src 'none'`.

## 6. The page

In this order, each a `<section>` with this id (never nested):

1. `hero`: "Good morning.", the date and hours of the shift, one sentence with issues in, fixes merged and what needs you, a "Play the briefing" button.
2. `stats`: five cards, each `data-stat="<name>" data-value="<value>"`: `merged`, `proven`, `first-try` (as `3/5`), `lessons`, `needs-you`.
3. `needs-you`: one row per issue with the reason and a link. If empty, say that nothing is waiting.
4. `crash-resume`: each outage with when, how long, what was in progress and how that ended. Say whether the log shows any pull request, case comment or merge repeated after a restart.
5. `what-went-wrong`: errors, failed gates, handovers, crashes, silences, unfinished issues, in time order. If there is nothing, say that nothing was logged as going wrong.
6. `what-the-crew-learned`: lessons, then first-try results in order, before and after the first lesson stored from a failed gate. State the counts, and that a small sample is not proof that memory caused it.
7. `night-timeline`: one row per issue on a shared time axis, a bar from first to last event, a shape and a word for the outcome, a hatched band for time down. Below it, the full log as a table that opens on click.
8. `voice-briefing`: the text, and play, pause and stop.
9. `cases`: one `<details id="case-<n>" data-outcome="merged|needs-human|unverified|unfinished">` per issue: report → hypotheses → bar of test runs → causal timeline → pull request and Sonar badge → status.
10. `data-notes`, only if there are notes.

All times are IST in 12-hour form. The page must be readable without JavaScript and at 360 px wide.

**Voice briefing.** Browser Web Speech API, at most 150 words (60 seconds). Speak one sentence at a time, because Chrome stops long speech. Put each sentence in `<span data-say>`. If the browser has no voices, say so and leave the text.

**Chat summary.** Plain text under 2,000 characters (Discord's limit). Put U+200B after every `@` in issue text and swap `<` `>` for `‹` `›`, so a title like "@everyone" pings nobody.

## 7. Design

Fonts: Playfair Display for headings and big numbers, Inter for text, JetBrains Mono for code and issue numbers.

| | Light "Royal" | Dark "Midnight Emerald" |
|---|---|---|
| Background / cards / border | `#FBF8F1` / `#FFFFFF` / `#EADFC6` | `#06130E` / `#0C1F17` / `#173628` |
| Accent / soft accent | `#C9A227` / `#F3E6BD` | `#2BD67B` / `#123A27` |
| Second accent | `#9C7A12` | `#D4AF37`, small touches |
| Text / muted | `#1F1A12` / `#7A6F5A` | `#E6F2EC` / `#8FB3A2` |

- Gold on white is too faint for small text. Use it for large text, lines and shapes.
- Never show a state by color alone. Add a shape and a word.
- Sun/moon button. Follows the system until pressed, then remembers the choice in `localStorage` inside try/catch.
- Motion uses `transform` and `opacity` only, with `cubic-bezier(0.22,1,0.36,1)`. Theme cross-fade 450 ms (`document.startViewTransition`, instant if missing). Buttons lift on hover, press to 0.97 and ripple. Cards fade up one after another. Numbers count up to the value already in the HTML. Causal timeline steps appear on scroll while their line draws. Cases open and close smoothly.
- With `prefers-reduced-motion`, or when printed, everything is simply there.

## 8. Build order

One Tirion prompt per step, in `reporter/prompts/`. Each step has its own test, so a mistake shows up at once.

| Step | File | Check |
|---|---|---|
| 1 | `lib/clean.mjs` | `test/step-1.test.mjs` |
| 2 | `lib/read.mjs` | `test/step-2.test.mjs` |
| 3 | `lib/model.mjs` | `test/step-3.test.mjs` |
| 4 | `lib/text.mjs` | `test/step-4.test.mjs` |
| 5 | `lib/page.mjs`, `generate.mjs`, a tiny `assets/report.css` | `test/acceptance.test.mjs`, all 20 |
| 6 | `assets/report.css` | `test/step-6.test.mjs` and acceptance |
| 7 | `assets/report.client.js` | `test/step-7.test.mjs` and acceptance |

All seven must be in murphy-spec before 4:30 PM, because its source is frozen after that. Steps 1 to 5 alone already give a working, plain report.

For Sonar: exclude `reporter/sample/**`, `reporter/assets/fonts/**` and the generated `morning-report.html` from the scan.

## 9. What the modules share

Times are milliseconds since 1970, or `null` when unknown. Missing text is `''`, missing numbers are `null`, missing lists are `[]`.

**`lib/clean.mjs`**
- `cleanText(value, max = 600)` → string. Section 5 rules, trimmed, cut to `max` characters with `…` at the end. Null gives `''`.
- `cleanLink(value)` → the address, or `''` if it is not a safe `https:` link.
- `html` → template tag. Escapes every value, joins arrays, prints nothing for null, undefined and false. Its result is not escaped again. `String(result)` gives the text.
- `raw(text)` → marks this project's own CSS or script as safe for `html`. Never for log data.
- `clock(ms)` → `10:14 PM`, or `unknown time` for null. `longDate(ms)` → `Wednesday, 23 December 2026`. Both IST.
- `duration(ms)` → `8 minutes`, `1 hour 5 minutes`, `under a minute`.
- `plural(count, one, many)` → `1 fix`, `2 fixes`. `many` defaults to `one` plus `s`.

**`lib/read.mjs`**
- `parseEvents(text, { runId, sample })` → `{ events, notes }`.
- `readEvents(file, { runId, sample })` → a promise of the same.
- `readCases(dir, { sample })` → a promise of `{ cases, notes }`. `cases` is a Map from issue number to case.
- An event is `{ time, runId, agent, issue, event, attempt, detail, link }`.
- A case is `{ issue, title, hypotheses, reproTest, runs, failures, verdict, confidence, timeline: [{ what, evidence }], fixPr, gate, status }`. Drop `runs` and `failures` together if they make no sense.
- `notes` is a list of plain sentences for the reader.

**`lib/model.mjs`**
- `buildModel({ runId, sample, events, cases, notes, generatedAt })` → the model:
  `{ runId, sample, generatedAt, events, issues, notes, start, end, outages, repeats, gates, problems, lessons, proven, merged, needsYou }`.
- An issue is `{ number, title, report, events, hypotheses, reproTest, confidence, timeline, verdict, runs, failures, gate, gateLink, pr, link, outcome, start, end, lastStep }`. `report` is the `detail` of `issue_received`. `outcome` is `merged`, `needs_human`, `unverified` or `unfinished` (the page writes `needs-human`). `lastStep` is an event. Without a case file the title is `Untitled issue`.
- `proven`, `merged` and `needsYou` are lists of issues.
- An outage is `{ start, end, length, logged, detail, inFlight: [{ number, title, step, outcome }] }`. `end` is null if there was no restart.
- `gates` is `{ tries: [{ issue, passed }], all, before, after }`, where the last three are `{ passed, total }`. `before` and `after` are null when no lesson followed a failed gate.
- A problem is `{ kind, time, issue, detail, link }`. The `detail` of a silence names both clock times. A lesson is `{ text, issue, time }`. `repeats` is a list of sentences.
- `eventLabel(name)` → readable name for an event. `adviceFor(issue)` → why an issue needs you. For `needs_human` it is the `detail` of that event, or a plain sentence if there is none.

**`lib/text.mjs`**
- `headline(model)` → `7 issues came in, 4 fixes merged, and 3 need you.` With one of each: `1 issue came in, 1 fix merged, and 1 needs you.` With none: `... and nothing is waiting for you.` For an empty log, a sentence with the word "empty".
- `briefing(model)` → `{ sentences, seconds }`, at 2.5 words a second.
- `chatSummary(model)` → string.

**`lib/page.mjs`**
- `renderPage(model, { css, script, fonts })` → the whole HTML page as a string.
