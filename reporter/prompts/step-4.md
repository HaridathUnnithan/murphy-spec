# Step 4 of 7: the spoken briefing and the chat summary

Work only in the `reporter` folder of this project. Do not change SPEC.md, anything in `test`, `sample` or `prompts`, or any file that this step does not name.
Use Node 22 ES modules and only built-in modules. Keep functions short and simple. Do not commit.

Read sections 3, 6 (voice briefing, chat summary) and 9 (`lib/text.mjs`) of `reporter/SPEC.md` first. They are the rules for this step.

## Do this

Create `reporter/lib/text.mjs` with `headline`, `briefing` and `chatSummary`. Take every number from the model.

- The briefing starts with "Good morning." and has at most 150 words. Always keep the main numbers. Leave out single issues and lessons first when it gets too long.
- Shorten long titles before speaking them.
- For an outage, say when it began and how long it lasted.
- Say each thing only if the model has it: outages, gate results, lessons, issues that need you.
- The chat summary lists merged issues with their links, then the ones that need you with the reason. Stop before 1,900 characters and say how many more are in the full report.
- For sample data, the second sentence of the briefing is "This is sample data. None of it happened." and the first summary line is "SAMPLE DATA. None of this happened."

## Check it

Run `node --test reporter/test/step-4.test.mjs` from the project folder. Read each failure, fix the code, and run it again until everything passes. Never change a test.
