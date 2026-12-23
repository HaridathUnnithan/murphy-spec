import { spawn } from 'node:child_process';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { createEvents } from '../crew/events.mjs';
import { loadConfig } from '../crew/config.mjs';

const mainFile = process.env.MURPHY_MAIN || fileURLToPath(new URL('main.mjs', import.meta.url));
const restartMs = Number(process.env.MURPHY_RESTART_MS || 10_000);

function runOnce() {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [mainFile], { stdio: 'inherit' });
    child.on('exit', (code, signal) => resolve(code ?? signal));
    child.on('error', (err) => resolve(err.message));
  });
}

function logCrash(reason) {
  try {
    createEvents(loadConfig(process.env)).emit('runner', null, 'crashed', { detail: `The shift stopped (${reason}). Starting it again.` });
  } catch (error) {
    console.error(error);
  }
}

let result = await runOnce();
while (result !== 0 && result !== 2) {
  logCrash(result);
  await delay(restartMs);
  result = await runOnce();
}
process.exitCode = result;
