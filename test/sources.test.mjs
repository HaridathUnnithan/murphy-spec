import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { projectText } from '../src/crew/sources.mjs';
import { ISSUE, givesTimeline, makeCrew, makeZoo, stubTirion, writesFix, writesRepro } from './helpers.mjs';

test('every prompt holds the code, so no request is spent on reading it', async () => {
  const tirion = stubTirion(writesRepro, givesTimeline, writesFix);
  const crew = makeCrew(makeZoo(), tirion);
  await crew.investigate(ISSUE);
  await crew.fix(ISSUE);
  const [detective, timeline, fix] = tirion.calls.map((call) => call.prompt);
  for (const prompt of [detective, fix]) assert.match(prompt, /<file path="shop\.py">\ndef average/);
  assert.match(timeline, /<file path="shop\.py">\n1\| def average/);
  assert.match(timeline, /<file path="tests\/repro\/test_issue_12\.py">/);
});

test('hidden folders are left out, and a big project is not pasted at all', () => {
  const { root } = makeZoo();
  const seed = path.join(root, 'seed');
  assert.doesNotMatch(projectText(seed), /\.git/);
  fs.writeFileSync(path.join(seed, 'big.py'), 'x = 1\n'.repeat(20_000));
  assert.equal(projectText(seed), '');
});
