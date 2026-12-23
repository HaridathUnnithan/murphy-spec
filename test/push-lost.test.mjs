import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createWorkspace } from '../src/crew/workspace.mjs';
import { makeZoo } from './helpers.mjs';
import { makeConfig } from './shift-helpers.mjs';

test('a push that never gets through is an error', async () => {
  const zoo = makeZoo();
  const config = { ...makeConfig(path.join(zoo.root, 'murphy')), zooUrl: zoo.remote, gitWaitMs: 1 };
  const workspace = createWorkspace(config, 'surgeon');
  await workspace.prepare();
  fs.renameSync(zoo.remote, `${zoo.remote}.away`);
  await assert.rejects(workspace.push('fix/issue-12'), /Git command failed/);
});
