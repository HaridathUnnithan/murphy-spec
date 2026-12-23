// The issue number and the pull request number differ. Mixing them up would merge on another change's result.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGatekeeper } from '../src/shift/gatekeeper.mjs';
import { ISSUE, VIOLATION, makeConfig, makeEvents, readEvents, stubGitHub, stubMemory } from './shift-helpers.mjs';

const FIXED = { branch: 'fix/issue-12', commit: 'c1' };

function make(status, extra = {}) {
  const config = makeConfig(undefined, extra);
  const asked = [];
  const sonar = {
    gate: async (number) => { asked.push(['gate', number]); return { status, sha: 'c1' }; },
    violations: async (number) => { asked.push(['violations', number]); return [VIOLATION]; },
    link: (number) => `https://sonarcloud.io/x?pullRequest=${number}`,
  };
  const github = stubGitHub();
  const gatekeeper = createGatekeeper({ config, github: github.api, sonar, memory: stubMemory(), events: makeEvents(config), sleep: async () => {} });
  return { config, asked, github, gatekeeper };
}

test('SonarQube is asked about the pull request, not about the issue', async () => {
  const { gatekeeper, asked, config } = make('ERROR');
  assert.equal((await gatekeeper.check(ISSUE, FIXED, 1)).outcome, 'retry');
  assert.deepEqual(asked, [['gate', 41], ['violations', 41]]);
  assert.match(readEvents(config).find((entry) => entry.event === 'gate_failed').link, /pullRequest=41$/);
});

test('the branch is looked up under the owner of bug-zoo, and the base is the default branch', async () => {
  const { gatekeeper, github } = make('OK', { zooRepo: 'someone/bug-zoo' });
  const routes = [];
  const { request } = github.api;
  github.api.request = async (route, options) => {
    routes.push(route);
    const answer = await request(route, options);
    return route === '' ? { ...answer, data: { default_branch: 'trunk' } } : answer;
  };
  await gatekeeper.check(ISSUE, FIXED, 1);
  assert.ok(routes.some((route) => route.includes(encodeURIComponent('someone:fix/issue-12'))), routes.join(' '));
  assert.equal(github.pulls[0].base, 'trunk');
});
