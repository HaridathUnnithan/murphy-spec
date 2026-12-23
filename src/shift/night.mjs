import fs from 'node:fs';
import path from 'node:path';
import { createDurable } from './durable.mjs';
import { readJson, writeJson } from '../crew/files.mjs';

const MINUTE = 60_000;
const GRACE_MS = 15 * MINUTE;
const HEARTBEAT_MS = 15 * MINUTE;
const ROUND_MS = MINUTE;

export function createNight({ config, crew, gatekeeper, report, sleep, now = Date.now, ...options }) {
  let endsAt = 0;
  let doing = 'Waiting for new issues';
  let lastError;

  const isOver = () => now() >= endsAt;
  const sleepUntilEnd = (ms) => sleep(Math.max(0, Math.min(ms, endsAt - now())));

  const log = (event, detail) => {
    crew.events.emit('runner', null, event, { detail });
  };

  const logError = (error) => {
    const message = String(error?.message ?? error);
    if (message === lastError) return;
    lastError = message;
    try {
      log('error', message);
    } catch (failure) {
      console.error(failure);
    }
  };

  const orThrow = (result) => {
    if (!result.ok && !result.needsHuman) {
      throw new Error(result.error ?? 'The step failed');
    }
    return result;
  };

  const handlers = {
    detective: async ({ issue }) => {
      const { verdict, needsHuman, error } = orThrow(await crew.investigate(issue));
      if (needsHuman) return gatekeeper.handOver(issue, 1, error, { issue: issue.number, title: issue.title });
      return { verdict };
    },
    surgeon: async ({ issue, sonarErrors }) => {
      const { branch, commit, needsHuman, error } = orThrow(await crew.fix(issue, sonarErrors));
      return { branch, commit, needsHuman, error };
    },
    gatekeeper: async ({ issue, attempt, fixed }) => {
      try {
        if (fixed.needsHuman) return await gatekeeper.handOver(issue, attempt, fixed.error);
        return await gatekeeper.check(issue, { branch: fixed.branch, commit: fixed.commit }, attempt);
      } catch (error) {
        crew.events.emit('gatekeeper', issue, 'error', { attempt, detail: error.message });
        throw error;
      }
    },
    reporter: async () => {
      await report();
      return {};
    }
  };

  const durable = createDurable({ config, handlers, sleep: sleepUntilEnd, isOver, now, ...options });

  const step = async (agent, issue, attempt, extra) => {
    doing = `Working on #${issue.number}: ${agent}`;
    return await durable.step(agent, issue, attempt, extra);
  };

  async function handleIssue(issue) {
    const found = await step('detective', issue, 1);
    if (!['confirmed', 'intermittent'].includes(found.verdict)) return;
    let sonarErrors = [];
    for (const attempt of [1, 2]) {
      const fixed = await step('surgeon', issue, attempt, { sonarErrors });
      if (fixed.halted) return;
      const result = await step('gatekeeper', issue, attempt, { fixed });
      if (result.outcome !== 'retry') return;
      sonarErrors = result.violations;
    }
  }

  async function openIssues() {
    const known = await durable.knownIssues();
    let listed = [];
    try {
      listed = await crew.github.listOpenBugs();
    } catch (error) {
      logError(error);
    }
    const map = new Map();
    for (const issue of [...known, ...listed]) {
      if (!map.has(issue.number)) {
        map.set(issue.number, issue);
      }
    }
    return Array.from(map.values()).sort((a, b) => a.number - b.number);
  }

  async function reportNow() {
    try {
      await durable.runOnce('reporter');
    } catch (error) {
      logError(error);
    }
  }

  async function oneRound() {
    for (const issue of await openIssues()) {
      if (isOver()) return;
      const before = durable.dispatchedCount();
      try {
        await handleIssue(issue);
      } catch (error) {
        logError(error);
      }
      if (durable.dispatchedCount() > before) {
        await reportNow();
      }
    }
    doing = 'Waiting for new issues';
  }

  async function loop() {
    while (!isOver()) {
      try {
        await oneRound();
      } catch (error) {
        logError(error);
      }
      const rest = Math.min(ROUND_MS, endsAt - now());
      if (rest > 0) await sleep(rest);
    }
  }

  function parseLine(line) {
    try {
      return JSON.parse(line);
    } catch {
      return undefined; // A line that was cut off by a crash.
    }
  }

  function readEntries() {
    if (!fs.existsSync(config.eventsFile)) return [];
    return fs.readFileSync(config.eventsFile, 'utf8').split('\n').map(parseLine);
  }

  function lastStep() {
    const last = readEntries().findLast((entry) => Number.isInteger(entry?.issue));
    return last ? `#${last.issue} ${last.event}` : 'nothing yet';
  }

  function startNight() {
    const file = path.join(config.stateDir, 'night.json');
    const saved = readJson(file);
    if (saved?.endsAt) {
      endsAt = saved.endsAt;
      log('resumed', `The shift goes on after ${lastStep()}`);
      return;
    }
    const startedAt = now();
    endsAt = startedAt + config.hours * 60 * MINUTE;
    writeJson(file, { startedAt, endsAt });
    log('idle_check', 'Shift started');
  }

  async function run() {
    startNight();
    await durable.open();
    const heartbeat = setInterval(() => {
      try {
        log('idle_check', doing);
      } catch (error) {
        console.error(error);
      }
    }, HEARTBEAT_MS);
    try {
      await Promise.race([loop(), sleep(endsAt + GRACE_MS - now())]);
    } finally {
      clearInterval(heartbeat);
    }
    try {
      await logUntouched();
    } catch (error) {
      logError(error);
    }
    try {
      log('idle_check', 'Shift ended');
    } catch (error) {
      logError(error);
    }
    try {
      await report();
    } catch (error) {
      logError(error);
    }
  }

  /** The report reads only the log, so a bug that nobody started has to be in it too. */
  async function logUntouched() {
    const logged = new Set(readEntries().map((entry) => entry?.issue));
    for (const issue of await openIssues()) {
      if (logged.has(issue.number)) continue;
      const detail = `${issue.title}: ${issue.body ?? ''}`.replace(/\s+/g, ' ').trim().slice(0, 500);
      crew.events.emit('runner', issue, 'issue_received', { detail, link: issue.url });
    }
  }

  return { run };
}
