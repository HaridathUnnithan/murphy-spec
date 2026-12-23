import fs from 'node:fs';
import path from 'node:path';

const RETRY_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
const SLEEP_VIEW = new Int32Array(new SharedArrayBuffer(4));

function sleepSync(ms) {
  Atomics.wait(SLEEP_VIEW, 0, 0, ms);
}

function issueNumber(issue) {
  if (typeof issue === 'object' && issue !== null) {
    return issue.number;
  }
  return issue;
}

function statePath(config, issue) {
  return path.join(config.stateDir, `issue-${issueNumber(issue)}.json`);
}

export function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    // A power cut can leave a damaged file. It counts as missing, so the work is done again.
    if (err.code === 'ENOENT' || err instanceof SyntaxError) return undefined;
    throw err;
  }
}

export function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`, { encoding: 'utf8', flush: true });

  const maxAttempts = process.platform === 'win32' ? 5 : 1;
  try {
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        fs.renameSync(temp, file);
        return;
      } catch (err) {
        const shouldRetry = attempt < maxAttempts && RETRY_CODES.has(err.code);
        if (!shouldRetry) throw err;
        sleepSync(25 * attempt);
      }
    }
  } catch (err) {
    try {
      fs.rmSync(temp, { force: true });
    } catch {
      // Ignore cleanup error on failed temp removal.
    }
    throw err;
  }
}

export function readState(config, issue) {
  return readJson(statePath(config, issue));
}

export function writeState(config, issue, value) {
  writeJson(statePath(config, issue), value);
}
