import path from 'node:path';
import fs from 'node:fs';
import { run } from './proc.mjs';

export function tirionEnv(env) {
  const next = { ...env };
  for (const name of Object.keys(next)) {
    if (name.endsWith('TOKEN')) {
      delete next[name];
    }
  }
  return next;
}

function findBalancedJson(text, start) {
  let balance = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < text.length; i++) {
    const char = text[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (char === '\\') {
      escaped = true;
      continue;
    }
    if (char === '"') {
      inString = !inString;
      continue;
    }
    if (!inString) {
      if (char === '{') balance++;
      else if (char === '}') balance--;

      if (balance === 0) {
        return text.slice(start, i + 1);
      }
    }
  }
  return null;
}

export function extractJson(text, key) {
  let start = -1;
  while ((start = text.indexOf('{', start + 1)) !== -1) {
    const candidate = findBalancedJson(text, start);
    if (candidate) {
      try {
        const obj = JSON.parse(candidate);
        if (obj && typeof obj === 'object' && key in obj) {
          return obj;
        }
      } catch {
        // Not valid JSON
      }
    }
  }
  return undefined;
}

const RATE_LIMIT_REGEX = /provider retry \d+|provider was being retried|\b(?:429 Too Many|503 Service)|rate limit|quota|high demand|overloaded/i;

export function readRun(result) {
  const { code, stdout, stderr, timedOut, durationMs } = result;
  let ok = false;
  let text = '';
  let status = null;
  let errorFromStdout = '';
  let requests = 0;
  try {
    const data = JSON.parse(stdout);
    status = data.outcome?.status;
    requests = data.model_steps ?? 0;
    ok = code === 0 && status === 'completed';
    // A run that reached its limit can still have said something useful.
    text = data.final_text || '';
    errorFromStdout = data.error || data.outcome?.reason || '';
  } catch {
    // Not JSON
  }

  const error = (result.error || errorFromStdout || stderr.split('\n').filter(Boolean).pop() || (code !== null ? `Exit code ${code}` : 'Failed to start')).toString();
  const didNotSucceed = !ok;
  // A run that stopped at its request limit got past any refusal, so its work is kept.
  const rateLimited = didNotSucceed && status !== 'incomplete' && (RATE_LIMIT_REGEX.test(stderr) || RATE_LIMIT_REGEX.test(error));
  const timedOutFinal = !rateLimited && (timedOut || (code === 143));
  const unavailable = didNotSucceed && !timedOutFinal && (rateLimited || status !== 'incomplete');

  return { ok, text, timedOut: timedOutFinal, unavailable, rateLimited, error, durationMs, requests };
}

const pauses = new Map();

function isPaused(model, now) {
  const state = pauses.get(model);
  return state && now < state.until;
}

function recordRefusal(model, now) {
  const state = pauses.get(model) || { delay: 15 * 60_000 };
  pauses.set(model, {
    until: now + state.delay,
    delay: state.delay * 2,
  });
}

function recordSuccess(model) {
  pauses.delete(model);
}

/** The free plan has a daily limit, so each run notes how many model requests it used. */
function countRequests(config, { model, mode, ok, requests, durationMs }) {
  const line = JSON.stringify({ ts: new Date().toISOString(), model, mode, ok, requests, durationMs });
  try {
    fs.mkdirSync(config.stateDir, { recursive: true });
    fs.appendFileSync(path.join(config.stateDir, 'requests.jsonl'), `${line}\n`);
  } catch (error) {
    console.error(`Could not note the model requests: ${error.message}`);
  }
}

export function createTirion(config, { runProcess = run, now = Date.now } = {}) {
  return {
    async ask(prompt, { cwd, mode } = {}) {
      const models = config.tirionModels.length > 0 ? config.tirionModels : [null];

      for (let i = 0; i < models.length; i++) {
        const model = models[i];
        const isLast = i === models.length - 1;
        const currentTime = now();

        if (model && isPaused(model, currentTime) && !isLast) {
          continue;
        }

        const args = [
          '--prompt', '-',
          '--mode', mode || 'ask',
          '--access', 'workspace',
          '--format', 'result-json',
          '--in-process',
          '--ephemeral',
          '--no-subagents',
          '--no-memory-auto-save',
          '--max-model-requests', String(config.tirionMaxRequests),
          '--timeout', '170',
        ];

        if (config.tirionProfile) {
          args.push('--build-provider-profile', config.tirionProfile);
        }
        if (model) {
          args.push('--build-base-model', model);
        }

        let tries = 0;
        let lastResult;
        while (tries < 3) {
          const result = await runProcess(config.tirionCommand, args, {
            cwd,
            env: tirionEnv(process.env),
            input: prompt,
            timeoutMs: config.tirionTimeoutMs,
          });

          lastResult = readRun(result);
          countRequests(config, { model, mode, ...lastResult });
          if (lastResult.ok) {
            if (model) recordSuccess(model);
            return lastResult;
          }

          if (lastResult.rateLimited) {
            if (model) recordRefusal(model, currentTime);
            break; // Try next model
          }

          if (result.code === 75 && tries < 2) {
            tries++;
            continue;
          }

          return lastResult;
        }
        
        if (i === models.length - 1) {
          return lastResult;
        }
      }
    },
  };
}
