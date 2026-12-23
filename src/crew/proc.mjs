import path from 'node:path';
import { spawn } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';

const CREDENTIAL_NAME = /^(?!.*AUTHOR).*(?:TOKEN|KEY|SECRET|PASSWORD|PASSWD|CREDENTIAL|AUTH)/i;

export function safeEnv(extra = {}, base = process.env) {
  const env = {};
  for (const [name, value] of Object.entries({ ...base, ...extra })) {
    if (value === undefined) continue;
    if (CREDENTIAL_NAME.test(name)) continue;
    env[name] = value;
  }
  env.PYTHONUTF8 = '1';
  env.PYTHONDONTWRITEBYTECODE = '1';
  return env;
}

function killTree(pid, onDone) {
  if (!pid) {
    onDone();
    return;
  }
  if (process.platform === 'win32') {
    const taskkill = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe');
    const killer = spawn(taskkill, ['/PID', String(pid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true,
    });
    setTimeout(onDone, 10_000).unref();
    killer.once('error', onDone);
    killer.once('close', onDone);
    return;
  }
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    // Process group may already have exited.
  }
  onDone();
}

export function run(command, args = [], { cwd, env, input, timeoutMs } = {}) {
  const start = Date.now();
  const isWin = process.platform === 'win32';

  return new Promise((resolve) => {
    const outDecoder = new StringDecoder('utf8');
    const errDecoder = new StringDecoder('utf8');
    let stdout = '';
    let stderr = '';
    let settled = false;
    let timedOut = false;
    let killing = false;
    let exitCode = null;
    let timer = null;
    let closeFallback = null;

    const child = spawn(command, args, {
      cwd,
      env: env ?? process.env,
      shell: false,
      detached: !isWin,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    function destroyStreams() {
      child.stdin.destroy();
      child.stdout.destroy();
      child.stderr.destroy();
    }

    function finish(code, error = null) {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (closeFallback) clearTimeout(closeFallback);
      stdout += outDecoder.end();
      stderr += errDecoder.end();
      resolve({
        code,
        stdout,
        stderr,
        timedOut,
        error,
        durationMs: Date.now() - start,
      });
    }

    child.stdin.on('error', () => {});
    if (input !== undefined && input !== null) {
      child.stdin.end(input);
    } else {
      child.stdin.end();
    }

    child.stdout.on('data', (chunk) => {
      stdout += outDecoder.write(chunk);
    });
    child.stderr.on('data', (chunk) => {
      stderr += errDecoder.write(chunk);
    });

    child.once('error', (err) => {
      destroyStreams();
      finish(null, err.message);
    });

    child.once('exit', (code) => {
      exitCode = code;
      if (killing) return;
      closeFallback = setTimeout(() => {
        destroyStreams();
        finish(exitCode, timedOut ? 'timed out' : null);
      }, 1000);
    });

    child.once('close', (code) => {
      if (killing) return;
      const finalCode = code ?? exitCode;
      finish(finalCode, timedOut ? 'timed out' : null);
    });

    if (timeoutMs !== undefined) {
      timer = setTimeout(() => {
        timedOut = true;
        killing = true;
        killTree(child.pid, () => {
          killing = false;
          destroyStreams();
          finish(exitCode, 'timed out');
        });
      }, timeoutMs);
    }
  });
}
