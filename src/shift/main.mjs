import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import process from 'node:process';
import { loadConfig } from '../crew/config.mjs';
import { createEvents } from '../crew/events.mjs';
import { createCrew } from '../crew/index.mjs';
import { createSonar } from './sonar.mjs';
import { createGatekeeper } from './gatekeeper.mjs';
import { createNight } from './night.mjs';
import { generateReport } from '../../reporter/generate.mjs';

const NEEDED = ['MURPHY_ZOO_REPO', 'MURPHY_RUN_ID', 'MURPHY_SONAR_PROJECT'];
const MAX_SLEEP = 2_000_000_000;

const sleep = (ms) => delay(Math.min(Math.max(ms, 0), MAX_SLEEP));

function stop(message) {
  console.error(message);
  process.exit(2);
}

function holdPort(port) {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      resolve(server);
    });
  });
}

function printingEvents(config) {
  const events = createEvents(config);
  return {
    ...events,
    emit(...args) {
      const entry = events.emit(...args);
      const issue = entry.issue ? ` #${entry.issue}` : '';
      console.log(`${entry.ts.slice(11, 16)} ${entry.agent}${issue} ${entry.event} ${entry.detail ?? ''}`.trimEnd());
      return entry;
    }
  };
}

async function main() {
  const missing = NEEDED.filter((name) => !process.env[name]);
  if (missing.length > 0) {
    stop(`Missing settings: ${missing.join(', ')}. See START.md.`);
  }

  try {
    await holdPort(Number(process.env.MURPHY_PORT || 47123));
  } catch {
    stop('A shift is already running on this computer.');
  }

  const config = loadConfig(process.env, {
    sonarProject: process.env.MURPHY_SONAR_PROJECT,
    sonarToken: process.env.SONAR_TOKEN || '',
    hours: Number(process.env.MURPHY_HOURS) || 6
  });

  const events = printingEvents(config);
  const crew = createCrew({ config, events });
  const sonar = createSonar(config, { sleep });
  const gatekeeper = createGatekeeper({ config, github: crew.github, sonar, memory: crew.memory, events, sleep });
  const report = async () => {
    await generateReport({ run: config.runId, root: config.root });
  };
  const night = createNight({ config, crew, gatekeeper, report, sleep });

  await night.run();
  process.exit(0);
}

await main();
