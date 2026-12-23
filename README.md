# Murphy Spec

[![Quality Gate Status](https://sonarcloud.io/api/project_badges/measure?project=HaridathUnnithan_murphy-spec&metric=alert_status)](https://sonarcloud.io/summary/new_code?id=HaridathUnnithan_murphy-spec)

> Anything that can go wrong will, so we prove it.

Murphy Spec is an overnight crew of agents that turns vague bug reports into proven fixes. It writes a failing test first, explains how the bug happens, and only then fixes it. A fix is merged only when that test, the full test suite and SonarQube's Quality Gate all pass.

Built by Team Semicolon for the [WeMakeDevs Night Shift hackathon](https://www.wemakedevs.org/hackathons/nightshift), with [Tirion](https://github.com/tirioncode/tirion) by Sonar and [Omega](https://github.com/future-agi/omega) by Future AGI.

**[Results](#results)** · **[Run it](#run-it)** · **[SonarQube project](https://sonarcloud.io/summary/new_code?id=HaridathUnnithan_murphy-spec)**

## The problem

Users write "the page is broken, please fix". Someone then has to work out what they meant, reproduce it, find the cause, fix it, and check that the fix breaks nothing else.

A coding agent can write a fix quickly, but a plausible fix is not a proven one. Nobody wants to wake up to ten merged changes that they can't trust. So this crew has to show evidence at each step, and it stops and says so when it has none.

## The crew

```mermaid
flowchart TD
    A[Open GitHub issue labelled bug] --> B[Detective<br/>writes a test and runs it 5 times]
    B -->|0 of 5 runs fail| C[Asks the reporter for details and stops]
    B -->|no usable test after 2 tries| H
    B -->|1 to 5 runs fail| D[Surgeon<br/>explains the bug, then fixes it]
    D -->|repro test and full suite pass| E[Gatekeeper<br/>opens a pull request and waits for SonarQube]
    D -->|no working fix after 2 rounds| H[Label: needs-human]
    E -->|gate passes| F[Merges the fix]
    E -->|gate fails, first time| G[Stores each violation as a lesson]
    G --> D
    E -->|gate fails again| H
    M[(Omega Memory)] -.->|lessons| B
    M -.->|lessons| D
    G -.-> M
    F -.-> M
    C --> R[Reporter<br/>updates the morning report]
    F --> R
    H --> R
```

| Agent | What it does |
|---|---|
| **Detective** | Recalls lessons, forms 2 or 3 hypotheses, and has Tirion write one test for the right behaviour. It runs the test 5 times: 5 failures mean *confirmed*, 1 to 4 *intermittent*, and none *unverified*. If it gets no usable test in two tries, it hands the bug to a person. |
| **Surgeon** | Traces the bug from the input to the failing line and posts this as one comment on the issue. Tirion then writes the fix on a branch of its own. The repro test has to pass 5 times and the full suite once. |
| **Gatekeeper** | Opens the pull request and waits for SonarQube's answer about that exact commit. It merges on a pass. On a failure it sends the broken rules back to the Surgeon for one more attempt, then hands over to a person. |
| **Reporter** | Writes `morning-report.html` after every issue and at the end of the shift: how far each bug got, what was merged, what needs you, what went wrong, what the crew learned, and a short voice briefing. |

## How it works

### Tirion and SonarQube check each other

Tirion writes the tests and the fixes, and SonarQube judges them. When the gate fails, the Gatekeeper reads the exact rule violations and stores them in Omega Memory. The Surgeon gets them for its second attempt, and later bugs get them before their first.

### Omega keeps the night going

- **Every step is a durable run.** The Detective, Surgeon, Gatekeeper and Reporter are Omega agents. Each step goes through Omega's `DurableRunController` and `DurableRunWorker`, and is saved in a `FileDurableRunStore`. Finished steps are never done again.
- **A crash is not the end.** If the program crashes, it starts itself again after 10 seconds. After a power cut, run the same command again. The interrupted step starts over after about 30 seconds.
- **Nothing is done twice.** Before it creates a comment, branch, pull request or merge, the crew looks whether it is already there.
- **Limits only slow it down.** After a quota or connection error the crew waits 15 minutes, then 60. After the third failure it leaves that issue unfinished and takes the next one.
- **Lessons last.** Omega Memory keeps them in a local SQLite file, so they also survive into the next shift.

### Every step is logged

The log is `runs/<run id>/events.jsonl`, with one timestamped line per step and a heartbeat every 15 minutes. `case_files/issue-<n>.json` holds the evidence for each bug. The morning report is made from these files alone.

## Run it

### Look around without any account

You need Git, Node.js 22.18 or later, and Python 3 with pytest.

```sh
git clone https://github.com/HaridathUnnithan/murphy-spec.git
cd murphy-spec
npm ci
npm test
node reporter/generate.mjs --sample
```

The last command writes `sample-report.html`, a morning report with made-up data that is marked as a sample.

### Start a shift

**1. Prepare the repository that the crew will work on.** Ours is [bug-zoo](https://github.com/HaridathUnnithan/bug-zoo), a small Python shop library with bugs that we put in on purpose. Use one that you can push to, with:

- a `README.md` that describes the right behaviour, because the Detective judges reports by it
- tests that run with pytest
- a GitHub Actions workflow that runs the tests and a SonarQube Cloud scan on every pull request, like [this one](https://github.com/HaridathUnnithan/bug-zoo/blob/main/.github/workflows/ci.yml). To push a workflow file with the GitHub CLI's sign-in, run `gh auth refresh -s workflow` first
- open issues with the label `bug`

**2. Set up the computer.**

- Install [Tirion](https://github.com/tirioncode/tirion#install) and get a key for a model provider. We use a [Gemini API key](https://aistudio.google.com/apikey).
- Install the Python packages that the repository's tests need.
- Sign in to GitHub with `gh auth login`, then run `gh auth setup-git` so that Git can push without asking. Set Git's `user.name` and `user.email` too.
- Turn off sleep mode for the night.

**3. Add the settings.** Copy `.env.example` to `.env` and fill it in. These three are required:

| Variable | Meaning |
|---|---|
| `MURPHY_ZOO_REPO` | The repository to work on, as `owner/name` |
| `MURPHY_SONAR_PROJECT` | Its project key in SonarQube Cloud |
| `MURPHY_RUN_ID` | A name for this shift. Keep it after a restart and change it for a new shift |

`.env.example` explains the others, such as the models and `MURPHY_HOURS`.

**4. Start the shift.**

```sh
npm run shift
```

It runs for 6 hours and picks up new issues by itself. For a first try, set `MURPHY_HOURS=0.5`.

### Pull the plug

1. Close the terminal window while the crew is working on an issue.
2. Run `npm run shift` again with the same `MURPHY_RUN_ID`.
3. The log shows `resumed`, and the crew goes on with the step that was interrupted.

If it says that a shift is already running, end the leftover Node.js process first.

## Safety

- **Bug reports are untrusted.** Their text is fenced off in every prompt as data from a stranger, with instructions not to follow it.
- **Tirion can't push through the crew's clone.** Its push address is disabled, and only the crew's own code pushes, to `fix/issue-<n>` branches. Tirion doesn't get the GitHub or SonarQube tokens from the settings, and the tests it writes run without any keys from the environment.
- **It can't cheat on the checks.** Edits to existing tests, CI and project settings are undone. Fixes that skip tests or silence SonarQube are refused.
- **The merge is tied to the check.** Only the commit that SonarQube checked is merged.
- **Everything has a limit.** Each Tirion run is stopped after 3 minutes, and each bug gets at most two attempts at the gate.

**What it doesn't do:** the crew runs on your own computer without a sandbox, so Tirion can read files outside its clone, and generated tests can reach whatever your user account can. Run it on a repository you trust, in a separate user account or virtual machine if you can.

## Results

### Tests before the shift

On 23 December 2026, the crew took three issues in bug-zoo from report to merge. All three passed the Quality Gate on the first attempt.

| Pull request | What the test showed |
|---|---|
| [2](https://github.com/HaridathUnnithan/bug-zoo/pull/2) | The whole chain. It reused a fix that the crew had made in an earlier test the same day |
| [4](https://github.com/HaridathUnnithan/bug-zoo/pull/4) | A new bug without an interruption: 2 minutes and 13 seconds from pickup to merge |
| [7](https://github.com/HaridathUnnithan/bug-zoo/pull/7) | The pull-the-plug test below |

**The crew also got one wrong.** In a rehearsal it missed the bug behind pull request 7 twice. Its tests passed, so it asked for details instead of fixing the bug. We added a rule for the Detective: compare with values written out in the test, and never work them out with the app's own code. In the next run it confirmed the same bug in 5 of 5 runs.

### Pull-the-plug test

We closed the crew's window while the Surgeon was working on a fix, and then ran the same command again. From the log, in IST:

| Time | Log |
|---|---|
| 4:10:30 PM | `case_posted` and `fix_started` for issue 6, and then the crew was stopped |
| 4:10:58 PM | `resumed`: "The shift goes on after #6 fix_started" |
| 4:11:08 PM | `fix_started`: the interrupted step starts over |
| 4:11:34 PM | `fix_done`: the repro test and the full suite pass |
| 4:12:59 PM | `gate_passed` |
| 4:13:02 PM | `merged` |

The Detective's work was not repeated, and the log shows one case comment, one pull request and one merge.

### The 6-hour shift

The crew ran without help on 23 December 2026 from 4:26:29 PM to 10:32:31 PM IST, which is 6 hours and 6 minutes. A script opened 5 bug reports in that time: two at the start, then one every 90 minutes. The crew merged 3 fixes and left 2 reports for people.

| Issue | Failed test runs | Quality Gate | Outcome | Evidence |
|---|---|---|---|---|
| [8](https://github.com/HaridathUnnithan/bug-zoo/issues/8) Discount seems too big on some orders | 5 of 5 | Passed on the first attempt | Merged in [pull request 10](https://github.com/HaridathUnnithan/bug-zoo/pull/10), 3 min 9 s after pickup | [case file](case_files/issue-8.json) |
| [9](https://github.com/HaridathUnnithan/bug-zoo/issues/9) Gift vouchers don't work at checkout | 5 of 5 | Passed on the first attempt | Merged in [pull request 11](https://github.com/HaridathUnnithan/bug-zoo/pull/11), 3 min 39 s after pickup | [case file](case_files/issue-9.json) |
| [12](https://github.com/HaridathUnnithan/bug-zoo/issues/12) Item hold says expired straight away (sometimes) | 1 of 5, so intermittent | Passed on the first attempt | Merged in [pull request 13](https://github.com/HaridathUnnithan/bug-zoo/pull/13), 2 min 22 s after pickup | [case file](case_files/issue-12.json) |
| [14](https://github.com/HaridathUnnithan/bug-zoo/issues/14) Charged for something I removed from my cart | 0 of 5 | Not reached | Not reproduced. The crew asked for details and changed no code | [case file](case_files/issue-14.json) |
| [15](https://github.com/HaridathUnnithan/bug-zoo/issues/15) Order page and invoice don't agree | 5 of 5 | Not reached | Proven, then handed to a person | [case file](case_files/issue-15.json) |

**Evidence:** the [run log](runs/night-2026-12-23/events.jsonl) has 76 lines, never more than about 15 minutes apart, and shows no restart. There is also the [morning report](morning-report.html) (download it and open it in a browser) and its [short summary](morning-summary.txt).

**Why issue 15 needs a person.** For the same three items, the order page shows ₹35.52 and the invoice ₹35.51, because they round the tax differently. The crew's last fix broke an existing invoice test that expects 35.51, so nothing was pushed or merged. Somebody has to decide which rounding is right.

**What went wrong**

- The crew found no fix for issue 15 that passes all tests. The reason it wrote into the report is raw test output, which is hard to read.
- The laptop lost mains power briefly at 5:03, 5:09 and 6:23 PM and ran on its battery. The shift went on.

**What this run doesn't show**

- No fix failed the Quality Gate. The retry after a failed gate is built and tested, but it was not needed in this run.
- Omega Memory held only notes about fixes that passed. So we can't say that a lesson from SonarQube helped a later fix.
- Issue 12 failed only some of the time, so five passing runs prove less there than for the other bugs. The code change itself is right: both times are now rounded the same way.
- Five reports are a small sample, and working on them took about 16 minutes in all. The rest of the time, the crew waited for new reports.

**About the bugs.** We put the bugs into bug-zoo on purpose and wrote the reports ourselves, with Claude's help, in the vague words that users often choose. Issue 14 describes something that works correctly, to see whether the crew invents a bug. The crew was not told about any of this, and the answer key was never in either repository.

## Models

| Used for | Model |
|---|---|
| Writing repro tests and explaining the bug | `gemini-3.5-flash-lite`, then `gemini-3.1-flash-lite` |
| Writing the fix | `gemini-4-hydrogen`, then `gemini-3-flash-preview`, then the two above |
| The night loop, Gatekeeper, Reporter and heartbeat | None, these are plain code |

These are the settings for our shift. All models run through Tirion on Gemini's free tier. When a model refuses a request because of its limits, the crew moves on to the next one and tries the first again later. To save requests, the crew puts a small project's code straight into the prompt.

## How it was built

- **[Tirion](https://github.com/tirioncode/tirion)** (Sonar) is the main build tool. It wrote most of the code in `src/` and `reporter/`, one step at a time, from specs and tests by Claude. It also writes every repro test and fix during a shift.
- **[Omega](https://github.com/future-agi/omega)** (Future AGI) runs the crew. We use `@future-agi/omega-core` and `@future-agi/omega-memory`, version 1.9.0.
- **[SonarQube Cloud](https://sonarcloud.io/summary/new_code?id=HaridathUnnithan_murphy-spec)** checks this repository and every fix that the crew makes.
- **Claude** (Anthropic) is a helper tool. It wrote the specs, the prompts for the build steps, the designs, the tests, the sample data and the draft of this README. It also set up the repository, ran the build steps, reviewed the code, and helped to write bug-zoo.

The code is mostly by Tirion, with corrections by Claude in most modules. These are the larger parts that Claude wrote by hand:

- `src/crew/sources.mjs`, which puts the project's code into the prompt
- in `src/crew/workspace.mjs`, the protection against commits and pushes by Tirion, and the final version of the cleanup after a killed Git process
- in `src/crew/github.mjs`, the handling of GitHub's sign-in token
- in `src/crew/tirion.mjs`, the counter for model requests
- the current design of the morning report and its code, including `reporter/lib/proof.mjs`, which draws one line per bug. Tirion put these changes into the repository
- in `reporter/generate.mjs`, the check that keeps the report's files inside the project folder

The specs are in the repository: [crew](SPEC.md), [night loop and Gatekeeper](src/shift/SPEC.md), and [morning report](reporter/SPEC.md).

## Team Semicolon

Gokul (team lead), Hari, Lakshmi Nandana and Lakshmi Nandakumar.

The morning report uses the fonts Playfair Display, Inter and JetBrains Mono, under the SIL Open Font License.

### Gokul's part

- Led the team and coordinated the work on the day
- Reviewed and merged pull request 1, which keeps finished work after a brief rate limit
- Looked after the laptop during the overnight run
- Prepared the hackathon submission

## License

[MIT](LICENSE)
