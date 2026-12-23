// Runs one night in its own process, so a test can kill it in the middle of a step.
import fs from 'node:fs';
import path from 'node:path';
import { createNight } from '../src/shift/night.mjs';
import { ISSUE, makeConfig, makeEvents, stubGitHub } from './shift-helpers.mjs';

const [root, mode] = process.argv.slice(2);
const config = makeConfig(root, { recoverStaleAfterMs: 300, hours: 6 });
const count = (name) => fs.appendFileSync(path.join(root, 'calls.txt'), `${name}\n`);
const crew = {
  events: makeEvents(config),
  github: stubGitHub().api,
  investigate: async () => { count('investigate'); return { ok: true, verdict: 'confirmed' }; },
  fix: async () => {
    count('fix');
    if (mode === 'hang') await new Promise((resolve) => { setTimeout(resolve, 60_000); });
    return { ok: true, branch: 'fix/issue-12', commit: 'c1' };
  },
};
const gatekeeper = { check: async () => { count('check'); return { outcome: 'merged' }; } };
const report = async () => { count('report'); };
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, Math.min(ms, 2_000_000_000)); });
await createNight({ config, crew, gatekeeper, report, sleep, pollIntervalMs: 50 }).run(ISSUE);
