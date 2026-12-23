# Starting the shift

## Build it

Copy `src/shift` and `test` from this kit into murphy-spec, run `npm install @future-agi/omega-core@1.9.0 --save-exact`, then one Tirion run per step, in order:

```
tirion --prompt "Read src/shift/prompts/step-1.md and do exactly what it says."
```

Steps 1, 2 and 3 do not depend on each other. Step 4 needs 3, and step 5 needs all of them.

Add `omega-memory.db*` to `.gitignore`. `.env` and `runs/*/state/` are already there.

## Settings

Put these in `.env` in the murphy-spec folder, next to the ones in HANDOFF.md:

| Variable | Tonight |
|---|---|
| `MURPHY_ZOO_REPO` | `HaridathUnnithan/bug-zoo` |
| `MURPHY_SONAR_PROJECT` | `HaridathUnnithan_bug-zoo` |
| `MURPHY_RUN_ID` | `night-2026-12-23` for the real run only |
| `MURPHY_HOURS` | leave out for 6 hours |
| `SONAR_TOKEN` | only if the SonarQube project is private |

## Smoke test and pull-the-plug test

- **Use another `MURPHY_RUN_ID`, such as `smoke-1`.** A run id remembers its end time and its finished issues. With tonight's id, the real run would carry on the smoke test and end early.
- Use a scratch copy of bug-zoo with its own SonarQube project. A bug that is fixed in the real one is gone tonight.
- `MURPHY_HOURS=0.5` gives a half-hour night, including the final report.
- Pull the plug: close the terminal window while an issue is in work, then run `npm run shift` again with the same run id. The log shows `resumed`. The interrupted step starts again after about 30 seconds.
- "Another shift is already running" means that a node process is left. End it in Task Manager first.

## How the night behaves

- One issue at a time, oldest first. New issues are picked up within a minute after the current one.
- When a step fails for a passing reason (quota, Wi-Fi, no gate result in 4 minutes), the whole crew waits 15 minutes, then 60. When the model could not write a usable repro test, only that issue is stuck and the wait is 1 minute. After the third failure the issue stays unfinished and the next one starts.
- If the program itself crashes, it starts again after 10 seconds.
- The report is written after every issue and at the end. At the end time a running step gets up to 15 more minutes.
- All steps run as Omega durable runs in `runs/<run id>/state/omega-runs.json`. The shift and the Gatekeeper call no model.
