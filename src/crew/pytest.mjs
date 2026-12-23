import { run, safeEnv } from './proc.mjs';

export function createPytest(config) {
  function checkStart(res) {
    if (res.code === null && !res.timedOut) {
      throw new Error(`Could not start ${config.python}: ${res.error}`);
    }
  }

  function isBroken(res, testFile) {
    if (res.code === 0 || res.timedOut) return false;
    if (res.code !== 1) return true;
    const output = res.stdout + res.stderr;
    const lines = output.split(/\r?\n/);
    const match = lines
      .map(l => l.match(/^(.+\.py):(\d+): (\w+)\s*$/))
      .filter(Boolean)
      .at(-1);
    if (!match) return false;

    const [, filePath, , errorName] = match;
    const brokenErrors = ['NameError', 'ImportError', 'ModuleNotFoundError', 'AttributeError', 'TypeError'];
    if (brokenErrors.includes(errorName)) {
      const normalizedFile = filePath.replace(/\\/g, '/');
      const normalizedTestFile = testFile.replace(/\\/g, '/');
      if (normalizedTestFile.endsWith(normalizedFile) || normalizedFile.endsWith(normalizedTestFile)) return true;
    }
    return false;
  }

  return {
    async repeat(cwd, testFile, times) {
      let runs = 0;
      let failures = 0;
      let broken = false;
      let firstOutput = '';
      let lastOutput = '';

      for (let i = 0; i < times; i++) {
        if (i > 0) await new Promise(r => setTimeout(r, config.runGapMs));
        const res = await run(config.python, ['-m', 'pytest', '-q', '-p', 'no:cacheprovider', testFile], {
          cwd,
          env: safeEnv(),
          timeoutMs: 60_000,
        });
        checkStart(res);
        runs++;
        const out = res.stdout + res.stderr;
        lastOutput = out;
        if (!firstOutput && (res.code !== 0 || isBroken(res, testFile))) {
          firstOutput = out;
        }

        if (isBroken(res, testFile)) {
          broken = true;
          break;
        }
        if (res.timedOut || (res.code !== 0 && !isBroken(res, testFile))) {
          failures++;
        }
      }

      const output = firstOutput || lastOutput;
      return { runs, failures, broken, output };
    },

    async suite(cwd) {
      const res = await run(config.python, ['-m', 'pytest', '-q', '-p', 'no:cacheprovider'], {
        cwd,
        env: safeEnv(),
        timeoutMs: 300_000,
      });
      checkStart(res);
      return { ok: res.code === 0, output: res.stdout + res.stderr };
    }
  };
}
