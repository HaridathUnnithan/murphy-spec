import fs from 'node:fs';
import path from 'node:path';

const IST_OFFSET_MS = 19_800_000;

const ALLOWED_EVENTS = new Set([
  'issue_received',
  'memory_recalled',
  'hypotheses_ready',
  'repro_test_written',
  'repro_confirmed',
  'repro_intermittent',
  'repro_unverified',
  'case_posted',
  'fix_started',
  'fix_done',
  'pr_opened',
  'gate_passed',
  'gate_failed',
  'retried',
  'memory_stored',
  'merged',
  'needs_human',
  'error',
  'crashed',
  'resumed',
  'idle_check',
]);

function formatIst(date = new Date()) {
  const ist = new Date(date.getTime() + IST_OFFSET_MS);
  return `${ist.toISOString().slice(0, 19)}+05:30`;
}

function normalizeIssue(issue) {
  if (issue === null || issue === undefined) return null;
  if (typeof issue === 'object') {
    return typeof issue.number === 'number' ? issue.number : null;
  }
  return typeof issue === 'number' && Number.isFinite(issue) ? issue : null;
}

function formatDurationSeconds(durationMs) {
  if (typeof durationMs !== 'number' || !Number.isFinite(durationMs)) return null;
  return Number((durationMs / 1000).toFixed(3));
}

export function createEvents(config) {
  const file = config.eventsFile;

  function emit(agent, issue, event, { attempt, durationMs, detail, link } = {}) {
    if (!ALLOWED_EVENTS.has(event)) {
      throw new Error(`Unknown event: ${event}`);
    }

    const record = {
      ts: formatIst(),
      run_id: config.runId,
      agent,
      issue: normalizeIssue(issue),
      event,
      attempt: attempt ?? null,
      duration_s: formatDurationSeconds(durationMs),
      detail: detail ?? null,
      link: link ?? null,
    };

    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, `${JSON.stringify(record)}\n`, 'utf8');
    return record;
  }

  return { file, emit };
}
