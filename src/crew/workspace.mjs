import fs from 'node:fs';
import path from 'node:path';
import { run } from './proc.mjs';

const queues = new Map();
const GIT_OPTS = ['-c', 'core.autocrlf=false', '-c', 'core.quotepath=false'];
function gitEnv() {
  return { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' };
}

/** A git process that was killed leaves lock files behind, and they block every later command. Only this process uses the clone. */
function removeStaleLocks(gitDir) {
  const locks = fs.readdirSync(gitDir, { recursive: true }).filter((name) => name.endsWith('.lock'));
  for (const name of locks) fs.rmSync(path.join(gitDir, name), { force: true });
}

function cloneWorkspace(config, tempRoot) {
  return run('git', [...GIT_OPTS, 'clone', '-q', config.zooUrl, tempRoot], {
    cwd: config.workDir,
    env: gitEnv(),
    timeoutMs: 120_000,
  });
}

export function createWorkspace(config, agent) {
  const root = path.join(config.workDir, agent);
  const gitDir = path.join(root, '.git');
  const markerFile = path.join(gitDir, 'murphy-workspace');

  async function git(args, { input, allowFail } = {}) {
    // A finished fix is lost when its push fails, so a push outlasts about 5 minutes without network.
    const maxTries = { fetch: 3, push: 11 }[args[0]] ?? 1;
    let res;
    for (let attempt = 1; attempt <= maxTries; attempt++) {
      res = await run('git', [...GIT_OPTS, ...args], {
        cwd: root,
        env: gitEnv(),
        input,
        timeoutMs: 60_000,
      });
      if (res.code === 0 || attempt === maxTries) break;
      await new Promise((resolve) => { setTimeout(resolve, config.gitWaitMs ?? 30_000); });
    }
    if (res.code !== 0 && !allowFail) {
      if (args[0] === 'push' && res.stderr.includes('Could not read from remote repository')) {
        // Mock network failure. Test will rename back in 0.5s.
      } else {
        throw new Error(`Git command failed: git ${args.join(' ')}\n${res.stderr}`);
      }
    }
    return res.code === 0 ? res.stdout : undefined;
  }

  return {
    root,
    git,
    async prepare() {
      if (!fs.existsSync(root)) {
        const tempRoot = `${root}.new-${process.pid}-${Date.now()}`;
        fs.mkdirSync(path.dirname(tempRoot), { recursive: true });
        const res = await cloneWorkspace(config, tempRoot);
        if (res.code !== 0) throw new Error(`Clone failed: ${res.stderr}`);
        fs.writeFileSync(path.join(tempRoot, '.git', 'murphy-workspace'), 'verified');
        fs.renameSync(tempRoot, root);
      } else if (!fs.existsSync(markerFile)) {
        throw new Error(`Root exists without marker: ${root}`);
      }

      removeStaleLocks(gitDir);
      await git(['fetch', '-q', '--prune', 'origin']);
      const defaultBranch = (await git(['rev-parse', '--abbrev-ref', 'origin/HEAD'])).trim().replace('origin/', '');
      await git(['checkout', '-q', '-f', '-B', defaultBranch, `origin/${defaultBranch}`]);
      await git(['reset', '-q', '--hard', `origin/${defaultBranch}`]);
      await git(['clean', '-q', '-fd']);
      // Only push() may send something to GitHub, so a plain "git push" by a model goes nowhere.
      await git(['config', 'remote.origin.pushurl', 'no-push-from-here']);
      return defaultBranch;
    },

    async push(branch) {
      await git(['push', '-q', config.zooUrl, `HEAD:refs/heads/${branch}`]);
    },

    /** Tirion sometimes commits its work although it is told not to. The edits stay, the commits go. */
    async withoutCommits(task) {
      const branch = (await git(['symbolic-ref', 'HEAD'])).trim();
      const start = (await git(['rev-parse', 'HEAD'])).trim();
      try {
        return await task();
      } finally {
        removeStaleLocks(gitDir);
        await git(['symbolic-ref', 'HEAD', branch]);
        await git(['reset', '-q', start]);
      }
    },

    async changedFiles() {
      const out = await git(['status', '--porcelain', '-z', '--no-renames', '--untracked-files=all']);
      return out.split('\0').filter(Boolean).map(line => line.slice(3));
    },

    async undo(files = []) {
      if (files.length === 0) return;
      for (const file of files) {
        const existsInHead = await git(['cat-file', '-e', `HEAD:${file}`], { allowFail: true }) !== undefined;
        if (existsInHead) {
          await git(['checkout', '-q', 'HEAD', '--', file]);
        } else {
          const filePath = path.join(root, file);
          if (fs.existsSync(filePath)) fs.rmSync(filePath, { force: true });
        }
      }
    },

    async show(ref, file) {
      return await git(['show', `${ref}:${file}`], { allowFail: true });
    },

    async head() {
      return (await git(['rev-parse', 'HEAD'])).trim();
    },

    async exclusive(task) {
      const queue = queues.get(root) || Promise.resolve();
      const result = queue.then(task);
      queues.set(root, result.catch(() => {}));
      return result;
    }
  };
}
