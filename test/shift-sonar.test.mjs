import test from 'node:test';
import assert from 'node:assert/strict';
import { createSonar } from '../src/shift/sonar.mjs';

const CONFIG = { sonarProject: 'o_bug-zoo', sonarToken: '' };

/** `routes` maps an API path to its answer, or to a list of answers given in turn. */
function make(routes, config = CONFIG) {
  const seen = [];
  const fetchImpl = async (url, options) => {
    const { pathname, searchParams } = new URL(url);
    seen.push({ pathname, query: Object.fromEntries(searchParams), headers: options.headers, signal: options.signal });
    const found = routes[pathname];
    const answer = Array.isArray(found) ? found.shift() : found;
    if (answer instanceof Error) throw answer;
    if (typeof answer === 'number') return { ok: false, status: answer, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => answer };
  };
  return { seen, sonar: createSonar(config, { fetchImpl, sleep: async () => {} }) };
}

const LIST = '/api/project_pull_requests/list';
const NONE = { '/api/issues/search': { issues: [] }, '/api/hotspots/search': { hotspots: [] } };

test('gate() gives the status and the commit of the right pull request', async () => {
  const pullRequests = [
    { key: '4', status: { qualityGateStatus: 'ERROR' }, commit: { sha: 'zzz' } },
    { key: '41', status: { qualityGateStatus: 'OK' }, commit: { sha: 'abc' } },
  ];
  const { sonar, seen } = make({ [LIST]: { pullRequests } });
  assert.deepEqual(await sonar.gate(41), { status: 'OK', sha: 'abc' });
  assert.equal(seen[0].query.project, 'o_bug-zoo');
  assert.ok(seen[0].signal, 'every request needs a timeout');
});

test('gate() is undefined before the first analysis', async () => {
  const { sonar } = make({ [LIST]: { pullRequests: [] } });
  assert.equal(await sonar.gate(41), undefined);
});

test('a token is sent when there is one, and no header when there is none', async () => {
  const without = make({ [LIST]: { pullRequests: [] } });
  await without.sonar.gate(1);
  assert.equal(without.seen[0].headers.Authorization, undefined);
  const withToken = make({ [LIST]: { pullRequests: [] } }, { ...CONFIG, sonarToken: 'abc' });
  await withToken.sonar.gate(1);
  assert.equal(withToken.seen[0].headers.Authorization, 'Bearer abc');
});

test('a request is tried 3 times in all, then it throws', async () => {
  const recovers = make({ [LIST]: [new Error('offline'), 503, { pullRequests: [] }] });
  assert.equal(await recovers.sonar.gate(41), undefined);
  assert.equal(recovers.seen.length, 3);
  const down = make({ [LIST]: 503 });
  await assert.rejects(down.sonar.gate(41), /503/);
  assert.equal(down.seen.length, 3);
});

test('violations() lists issues and security hotspots in one shape', async () => {
  const { sonar, seen } = make({
    '/api/issues/search': { issues: [{ rule: 'python:S5754', component: 'p:shop.py', line: 9, message: 'Be specific', severity: 'MAJOR' }] },
    '/api/hotspots/search': { hotspots: [{ ruleKey: 'python:S2245', component: 'p:shop.py', line: 3, message: 'Is this safe?' }] },
  });
  assert.deepEqual(await sonar.violations(41), [
    { rule: 'python:S5754', component: 'p:shop.py', line: 9, message: 'Be specific' },
    { rule: 'python:S2245', component: 'p:shop.py', line: 3, message: 'Is this safe?' },
  ]);
  const issues = seen.find((call) => call.pathname === '/api/issues/search').query;
  assert.deepEqual([issues.componentKeys, issues.pullRequest, issues.resolved], ['o_bug-zoo', '41', 'false']);
  const hotspots = seen.find((call) => call.pathname === '/api/hotspots/search').query;
  assert.deepEqual([hotspots.projectKey, hotspots.pullRequest, hotspots.status], ['o_bug-zoo', '41', 'TO_REVIEW']);
});

test('without issues, violations() names the failed gate conditions', async () => {
  const conditions = [
    { status: 'OK', metricKey: 'new_bugs', actualValue: '0', errorThreshold: '0' },
    { status: 'ERROR', metricKey: 'new_coverage', actualValue: '40', errorThreshold: '80' },
  ];
  const { sonar } = make({ ...NONE, '/api/qualitygates/project_status': { projectStatus: { conditions } } });
  const found = await sonar.violations(41);
  assert.equal(found.length, 1);
  assert.equal(found[0].rule, 'quality-gate');
  assert.match(found[0].message, /new_coverage.*40.*80/);
});

test('violations() is never empty, because an empty list would skip the retry', async () => {
  const { sonar } = make({ ...NONE, '/api/qualitygates/project_status': { projectStatus: { conditions: [] } } });
  const found = await sonar.violations(41);
  assert.equal(found.length, 1);
  assert.equal(found[0].rule, 'quality-gate');
});

test('violations() gives 10 entries at most', async () => {
  const issues = Array.from({ length: 30 }, (_, i) => ({ rule: `python:S${i}`, component: 'p:a.py', line: i, message: 'm' }));
  const { sonar } = make({ ...NONE, '/api/issues/search': { issues } });
  assert.equal((await sonar.violations(41)).length, 10);
});

test('link() opens the pull request on SonarQube Cloud', () => {
  const { sonar } = make({});
  assert.equal(sonar.link(41), 'https://sonarcloud.io/summary/new_code?id=o_bug-zoo&pullRequest=41');
});
