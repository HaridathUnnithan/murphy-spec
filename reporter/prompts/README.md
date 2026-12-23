# Building the morning report with Tirion

Copy the whole `reporter` folder into murphy-spec first. Then, from the murphy-spec folder, run one step at a time:

```
tirion --prompt "Read reporter/prompts/step-1.md and do exactly what it says."
node --test reporter/test/step-1.test.mjs
```

Go on to the next step only when the test passes, and commit after each one.

| Step | Test to run |
|---|---|
| 1 to 4 | `node --test reporter/test/step-N.test.mjs` |
| 5 | `node --test reporter/test/acceptance.test.mjs` |
| 6 and 7 | `node --test reporter/test/step-N.test.mjs reporter/test/acceptance.test.mjs` |

If a step fails, run:

```
tirion --prompt "Read reporter/prompts/step-1.md. The code is written, but its test fails. Run the test, find the cause and fix the code, not the test."
```

After step 5, `node reporter/generate.mjs --sample` makes `sample-report.html`, which you can open in the browser.
