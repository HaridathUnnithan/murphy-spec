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
  const zooRepo = overrides.zooRepo ?? env.MURPHY_ZOO_REPO ?? '';
  const zooUrl = env.MURPHY_ZOO_URL || (zooRepo ? `https://github.com/${zooRepo}.git` : '');

  const runId = overrides.runId ?? (env.MURPHY_RUN_ID || defaultRunId());
  const runsDir = path.join(root, 'runs');
  const casesDir = path.join(root, 'case_files');
  const workDir = path.join(root, '.work');
  const runDir = path.join(runsDir, runId);
  const stateDir = path.join(runDir, 'state');

  const splitModels = (val) => (val || '').split(',').map((m) => m.trim()).filter((m) => m.length > 0);
  const tirionModels = splitModels(env.MURPHY_TIRION_MODEL);
  const tirionFixModels = env.MURPHY_TIRION_FIX_MODEL ? splitModels(env.MURPHY_TIRION_FIX_MODEL) : tirionModels;

  return {
    root,
    runsDir,
    casesDir,
    workDir,
    runId,
    runDir,
    stateDir,
    eventsFile: path.join(runDir, 'events.jsonl'),
    memoryFile: path.join(root, 'omega-memory.db'),
    zooRepo,
    zooUrl: env.MURPHY_ZOO_URL || `https://github.com/${zooRepo}.git`,
    githubToken: env.GITHUB_TOKEN || env.GH_TOKEN || '',
    python: env.MURPHY_PYTHON || 'python',
    tirionCommand: env.MURPHY_TIRION || 'tirion',
    tirionProfile: env.MURPHY_TIRION_PROFILE || undefined,
    tirionModels,
    tirionFixModels,
    tirionMaxRequests: parseIntOr(env.MURPHY_TIRION_MAX_REQUESTS, 25),
    apiTimeoutMs: 60_000,
    tirionTimeoutMs: 180_000,
    runs: 5,
    runGapMs: 1_000,
    ...overrides,
  };
}
