import path from 'node:path';

function parseIntOr(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  const parsed = Number.parseInt(String(value), 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function defaultRunId() {
  const ist = new Date(Date.now() + 19_800_000);
  return `night-${ist.toISOString().slice(0, 10)}`;
}

export function loadConfig(env = process.env, overrides = {}) {
  const root = overrides.root ?? (env.MURPHY_ROOT || process.cwd());
  const zooRepo = overrides.zooRepo ?? env.MURPHY_ZOO_REPO;
  if (!zooRepo) {
    throw new Error('MURPHY_ZOO_REPO is required (expected owner/repo)');
  }

  const runId = overrides.runId ?? (env.MURPHY_RUN_ID || defaultRunId());
  const runsDir = path.join(root, 'runs');
  const casesDir = path.join(root, 'case_files');
  const workDir = path.join(root, '.work');
  const runDir = path.join(runsDir, runId);
  const stateDir = path.join(runDir, 'state');

  return {
    root,
    runsDir,
    casesDir,
    workDir,
    runId,
    runDir,
    stateDir,
    eventsFile: path.join(runDir, 'events.jsonl'),
    memoryFile: env.MURPHY_MEMORY_FILE || path.join(root, 'memory.json'),
    zooRepo,
    zooUrl: env.MURPHY_ZOO_URL || `https://github.com/${zooRepo}.git`,
    githubToken: env.GITHUB_TOKEN || env.GH_TOKEN || '',
    python: env.MURPHY_PYTHON || 'python',
    tirion: env.MURPHY_TIRION || 'tirion',
    tirionProfile: env.MURPHY_TIRION_PROFILE || undefined,
    tirionModel: env.MURPHY_TIRION_MODEL || undefined,
    tirionMaxRequests: parseIntOr(env.MURPHY_TIRION_MAX_REQUESTS, 25),
    apiTimeoutMs: parseIntOr(env.MURPHY_API_TIMEOUT_MS, 60_000),
    tirionTimeoutMs: parseIntOr(env.MURPHY_TIRION_TIMEOUT_MS, 180_000),
    runs: parseIntOr(env.MURPHY_RUNS, 5),
    runGapMs: parseIntOr(env.MURPHY_RUN_GAP_MS, 1_000),
    ...overrides,
  };
}
