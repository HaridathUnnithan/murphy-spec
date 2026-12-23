// Acceptance tests for the morning report. They only run the command and read its output,
// so they fit any implementation of SPEC.md.
// Run: node --test reporter/test/acceptance.test.mjs

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const REPORTER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GENERATOR = path.join(REPORTER, 'generate.mjs');
const SAMPLE = path.join(REPORTER, 'sample');
const RUN = 'night-test';
const REPO = 'https://github.com/team/bug-zoo';
const made = [];

after(() => made.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

function workspace() {
  const dir = mkdtempSync(path.join(tmpdir(), 'report-'));
  made.push(dir);
  return dir;
}

function run(dir, ...args) {
  return spawnSync(process.execPath, [GENERATOR, ...args], { cwd: dir, encoding: 'utf8', timeout: 30000 });
}

/** event('22:14', 'merged', 12) → one Contract A record */
function event(time, name, issue = null, extra = {}) {
  return {
    ts: `2026-12-23T${time}:05+05:30`, run_id: RUN, agent: 'detective', issue, event: name,
    attempt: 1, duration_s: 1, detail: '', link: '', ...extra,
  };
}

const jsonl = (events) => events.map((e) => `${typeof e === 'string' ? e : JSON.stringify(e)}\n`).join('');

function caseFile(issue, extra = {}) {
  return {
    issue, title: `Bug number ${issue}`, hypotheses: ['First idea'], repro_test: `tests/repro/test_issue_${issue}.py`,
    runs: 5, failures: 5, verdict: 'confirmed', confidence: 0.95, timeline: [{ step: 1, what: 'Input arrives', evidence: 'cart.py:10' }],
    fix_pr: '', gate: 'none', status: 'fixing', ...extra,
  };
}

function setUp({ log, cases }) {
  const dir = workspace();
  mkdirSync(path.join(dir, 'runs', RUN), { recursive: true });
  writeFileSync(path.join(dir, 'runs', RUN, 'events.jsonl'), typeof log === 'string' || Buffer.isBuffer(log) ? log : jsonl(log));
  if (cases) {
    mkdirSync(path.join(dir, 'case_files'));
    for (const [name, body] of Object.entries(cases)) {
      writeFileSync(path.join(dir, 'case_files', name), typeof body === 'string' ? body : JSON.stringify(body));
    }
  }
  return dir;
}

function readReport(dir, prefix) {
  const page = readFileSync(path.join(dir, `${prefix}-report.html`), 'utf8');
  return { page, summary: readFileSync(path.join(dir, `${prefix}-summary.txt`), 'utf8'), dir };
}

function report(input) {
  const dir = setUp(input);
  const result = run(dir, '--run', RUN);
  assert.equal(result.status, 0, `generator failed: ${result.stderr}`);
  return readReport(dir, 'morning');
}

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function decode(text) {
  return text.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) => {
    if (hex) return String.fromCodePoint(Number.parseInt(hex, 16));
    if (dec) return String.fromCodePoint(Number(dec));
    return NAMED[name] ?? all;
  });
}

/** What a reader sees: no styles, scripts or tags. */
function visible(markup) {
  const text = markup.replace(/<(style|script)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]*>/g, ' ');
  return decode(text).replace(/\s+/g, ' ');
}

function section(page, id) {
  const start = page.search(new RegExp(`<section\\b[^>]*\\bid="${id}"`));
  return start < 0 ? null : page.slice(start, page.indexOf('</section>', start));
}

const sectionText = (page, id) => visible(section(page, id) ?? assert.fail(`no section "${id}"`));

function attribute(tag, name) {
  return new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1];
}

function stat(page, name) {
  const tag = new RegExp(`<[^>]*\\bdata-stat="${name}"[^>]*>`).exec(page)?.[0];
  assert.ok(tag, `no stat "${name}"`);
  return attribute(tag, 'data-value');
}

function outcome(page, issue) {
  const tag = new RegExp(`<details\\b[^>]*\\bid="case-${issue}"[^>]*>`).exec(page)?.[0];
  return tag && attribute(tag, 'data-outcome');
}

const spoken = (page) => [...page.matchAll(/<span\b[^>]*\bdata-say\b[^>]*>([\s\S]*?)<\/span>/g)].map((m) => visible(m[1]).trim());

const fullNight = [
  event('17:00', 'issue_received', 1, { detail: 'coupon thing is wrong', link: `${REPO}/issues/1` }),
  event('17:02', 'repro_confirmed', 1, { detail: 'Test failed 5/5 runs' }),
  event('17:05', 'pr_opened', 1, { link: `${REPO}/pull/11` }),
  event('17:07', 'gate_failed', 1, { detail: 'python:S5754 in cart.py' }),
  event('17:08', 'memory_stored', 1, { detail: 'Never use a bare except.' }),
  event('17:09', 'retried', 1),
  event('17:11', 'gate_passed', 1),
  event('17:12', 'merged', 1, { link: `${REPO}/pull/11` }),
  event('17:20', 'issue_received', 2),
  event('17:22', 'repro_intermittent', 2, { detail: 'Test failed 2/5 runs' }),
  event('17:25', 'gate_passed', 2),
  event('17:26', 'merged', 2),
  event('17:40', 'issue_received', 3),
  event('17:42', 'repro_unverified', 3, { detail: 'Test failed 0/5 runs' }),
  event('17:50', 'issue_received', 4),
  event('17:52', 'repro_confirmed', 4),
  event('17:55', 'gate_failed', 4),
  event('17:59', 'needs_human', 4, { detail: 'Too complex after one retry' }),
  event('18:05', 'issue_received', 5),
  event('18:07', 'fix_started', 5),
];

test('a full night gives the right numbers, outcomes and sections', () => {
  const { page, summary } = report({ log: fullNight, cases: { 'issue-1.json': caseFile(1), 'issue-2.json': caseFile(2, { failures: 2, verdict: 'intermittent' }) } });
  const stats = Object.fromEntries(['merged', 'proven', 'first-try', 'lessons', 'needs-you'].map((n) => [n, stat(page, n)]));
  assert.deepEqual(stats, { merged: '2', proven: '3', 'first-try': '1/3', lessons: '1', 'needs-you': '3' });
  assert.deepEqual([1, 2, 3, 4, 5].map((n) => outcome(page, n)), ['merged', 'merged', 'unverified', 'needs-human', 'unfinished']);

  const ids = ['hero', 'stats', 'needs-you', 'crash-resume', 'what-went-wrong', 'what-the-crew-learned', 'night-timeline', 'voice-briefing', 'cases'];
  const found = [...page.matchAll(/<section\b[^>]*\bid="([^"]+)"/g)].map((m) => m[1]).filter((id) => ids.includes(id));
  assert.deepEqual(found, ids);

  assert.match(sectionText(page, 'what-went-wrong'), /python:S5754 in cart\.py/);
  assert.match(sectionText(page, 'what-the-crew-learned'), /Never use a bare except\./);
  assert.match(sectionText(page, 'needs-you'), /Too complex after one retry/);
  assert.match(sectionText(page, 'cases'), /Input arrives.*cart\.py:10/);
  assert.match(sectionText(page, 'night-timeline'), /5:12 PM/);
  assert.ok(page.includes(`href="${REPO}/pull/11"`));
  assert.match(summary, /#1\b/);
});

test('an empty log says so', () => {
  const { page } = report({ log: '' });
  assert.match(sectionText(page, 'hero'), /empty/i);
  assert.equal(stat(page, 'merged'), '0');
});

test('a quiet night does not invent problems', () => {
  const { page } = report({ log: [event('17:00', 'issue_received', 1), event('17:03', 'repro_confirmed', 1), event('17:06', 'gate_passed', 1), event('17:07', 'merged', 1)] });
  assert.match(sectionText(page, 'what-went-wrong'), /nothing was logged as going wrong/i);
  assert.equal(stat(page, 'needs-you'), '0');
  assert.match(sectionText(page, 'data-notes'), /case_files/);
});

test('a missing run stops with a reason and keeps the older report', () => {
  const dir = workspace();
  writeFileSync(path.join(dir, 'morning-report.html'), 'older');
  const result = run(dir, '--run', RUN);
  assert.equal(result.status, 1);
  assert.match(result.stderr, new RegExp(RUN));
  assert.doesNotMatch(result.stderr, /\n\s+at /, 'a reason, not a stack trace');
  assert.equal(readFileSync(path.join(dir, 'morning-report.html'), 'utf8'), 'older');
  assert.equal(run(dir).status, 1, '--run is required');
});

test('damaged lines are skipped, and the good half of a glued line is kept', () => {
  const glued = `{"ts":"2026-12-23T17:03:00+05:30","run_id":"${RUN}","agent":"surg${JSON.stringify(event('17:10', 'merged', 1))}`;
  const lines = [event('17:00', 'issue_received', '1'), 'not json', '', 'null', '[]', '42', { ts: 'x' }, glued, event('17:11', 'issue_received', 2)];
  const { page } = report({ log: `\uFEFF${jsonl(lines).replaceAll('\n', '\r\n')}\u0000\u0000{"ts":"2026-12-23T17:1` });
  assert.equal(outcome(page, 1), 'merged');
  assert.equal(outcome(page, 2), 'unfinished');
  assert.match(sectionText(page, 'data-notes'), /\b7\b/, 'seven damaged lines');
});

test('copies and lines from other runs are left out', () => {
  const merged = event('17:10', 'merged', 1);
  const { page } = report({ log: [event('17:00', 'issue_received', 1), merged, merged, event('17:20', 'merged', 9, { run_id: 'smoke-test' })] });
  assert.equal(stat(page, 'merged'), '1');
  assert.equal(outcome(page, 9), undefined);
  assert.doesNotMatch(sectionText(page, 'crash-resume'), /merged 2 times/);
});

test('events are put in time order, and unknown names or bad times do no harm', () => {
  const { page } = report({ log: [event('17:30', 'merged', 1), event('17:00', 'issue_received', 1), event('17:10', 'needs_human', 1), event('17:31', 'coffee_break', 1, { ts: 'soon' }), event('17:32', 'issue_received', 2, { ts: null })] });
  assert.equal(outcome(page, 1), 'merged');
  assert.equal(outcome(page, 2), 'unfinished');
  assert.match(sectionText(page, 'night-timeline'), /coffee.break/i);
  assert.doesNotMatch(visible(page), /Invalid Date|NaN|undefined|\bnull\b/);
});

test('case files: missing, broken, stale and overclaiming', () => {
  const { page } = report({
    log: [event('17:00', 'issue_received', 1), event('17:01', 'issue_received', 2), event('17:02', 'repro_confirmed', 3, { detail: 'Test failed 5/5 runs' })],
    cases: { 'issue-1.json': '{"issue":1,"title":"cut o', 'issue-2.json': caseFile(2, { status: 'merged', gate: 'passed', hypotheses: 'none', timeline: null, runs: -1, confidence: 'high' }), 'issue-77.json': caseFile(77, { title: 'Stale smoke test' }) },
  });
  assert.equal(outcome(page, 1), 'unfinished');
  assert.equal(outcome(page, 2), 'unfinished', 'the log decides, not the case file');
  assert.equal(outcome(page, 3), 'unfinished');
  assert.equal(outcome(page, 77), undefined);
  assert.equal(stat(page, 'merged'), '0');
  const notes = sectionText(page, 'data-notes');
  assert.match(notes, /issue-1\.json/);
  assert.match(notes, /#2\b.*merged/);
  assert.match(notes, /#77\b/);
  assert.doesNotMatch(visible(page), /Stale smoke test/);
});

test('a pulled plug is shown even though no crash line was written', () => {
  const { page } = report({ log: [event('17:00', 'issue_received', 1), event('17:04', 'fix_started', 1), event('17:12', 'resumed'), event('17:15', 'pr_opened', 1, { link: `${REPO}/pull/5` }), event('17:18', 'gate_passed', 1), event('17:19', 'merged', 1)] });
  const text = sectionText(page, 'crash-resume');
  assert.match(text, /5:04 PM/);
  assert.match(text, /5:12 PM/);
  assert.match(text, /8 minutes/);
  assert.match(text, /#1\b/);
});

test('a crash without a restart, and a long silence, are both admitted', () => {
  const { page } = report({ log: [event('17:00', 'issue_received', 1), event('18:00', 'idle_check'), event('18:05', 'crashed', null, { detail: 'Power cut' })] });
  assert.match(sectionText(page, 'crash-resume'), /6:05 PM/);
  const wrong = sectionText(page, 'what-went-wrong');
  assert.match(wrong, /Power cut/);
  assert.match(wrong, /5:00 PM.*6:00 PM/);
});

test('a second pull request for one issue is admitted', () => {
  const { page } = report({ log: [event('17:00', 'pr_opened', 1, { link: `${REPO}/pull/5` }), event('17:02', 'resumed'), event('17:03', 'pr_opened', 1, { link: `${REPO}/pull/6` })] });
  assert.match(sectionText(page, 'crash-resume'), /2 (?:different )?pull requests/);
});

test('hostile issue text stays text', () => {
  const attack = '</script><script>alert(1)</script><img src=x onerror=alert(2)>" onmouseover="alert(3)';
  const { page, summary } = report({
    log: [event('17:00', 'issue_received', 1, { detail: attack, link: 'javascript:alert(4)', agent: attack }), event('17:01', 'needs_human', 1, { detail: `@everyone ${attack}`, link: 'https://user:pw@evil.example/' })],
    cases: { 'issue-1.json': caseFile(1, { title: `@everyone <!channel> \u202Eevil ${attack}`, hypotheses: [attack], repro_test: attack, timeline: [{ step: 1, what: attack, evidence: attack }], fix_pr: 'data:text/html,x' }) },
  });
  assert.doesNotMatch(page, /<img src=x/i);
  assert.doesNotMatch(page, /<script>alert/i);
  assert.doesNotMatch(page, /<[^>]*"\s+onmouseover="alert/i);
  assert.doesNotMatch(page, /href="(?:javascript|data):/i);
  assert.doesNotMatch(page, /user:pw@/);
  assert.ok(!page.includes('\u202E'));
  assert.ok(visible(page).includes('<img src=x onerror=alert(2)>'), 'shown to the reader as plain text');
  assert.doesNotMatch(summary, /@everyone|<!channel>/);
});

test('tokens and home folders are hidden everywhere', () => {
  const secrets = [`ghp_${'a1B2'.repeat(9)}`, `github_pat_${'a1B2'.repeat(10)}`, `squ_${'ab12'.repeat(10)}`, `AIza${'aB3-'.repeat(9)}`, 'https://discord.com/api/webhooks/123/abcDEF'];
  const detail = `push failed ${secrets.join(' ')} in C:\\Users\\Someone\\zoo`;
  const { page, summary } = report({ log: [event('17:00', 'error', 1, { detail }), event('17:01', 'needs_human', 1, { detail })] });
  for (const secret of [...secrets, 'Someone']) {
    assert.ok(!page.includes(secret) && !summary.includes(secret), `${secret} leaked`);
  }
  assert.match(visible(page), /push failed \[hidden\]/);
});

test('Malayalam names survive, with their joiners', () => {
  const name = 'ലക്ഷ്മി നന്ദന ന്\u200D';
  const { page } = report({ log: [event('17:00', 'issue_received', 1)], cases: { 'issue-1.json': caseFile(1, { title: name }) } });
  assert.ok(visible(page).includes(name));
});

test('the page is one file that loads nothing', () => {
  const { page, dir } = report({ log: fullNight });
  assert.match(page, /^<!doctype html>/i);
  assert.match(page, /<meta[^>]+Content-Security-Policy[^>]+default-src (?:'|&#39;)none/i);
  assert.doesNotMatch(page, /<(?:script|img|iframe|source)\b[^>]*\bsrc=/i);
  assert.doesNotMatch(page, /<link\b[^>]*\bhref="(?!data:)/i);
  assert.doesNotMatch(page, /@import|url\(\s*["']?(?:https?:)?\/\//i);
  assert.match(page, /prefers-reduced-motion/);
  assert.deepEqual(readdirSync(dir).filter((f) => !['runs', 'case_files'].includes(f)).sort(), ['morning-report.html', 'morning-summary.txt'], 'no temporary files left');
});

test('briefing and summary stay short on a very busy night', () => {
  const log = Array.from({ length: 60 }, (_, i) => event('17:10', 'needs_human', i + 1, { detail: 'word '.repeat(100) }));
  const cases = Object.fromEntries(log.map((e) => [`issue-${e.issue}.json`, caseFile(e.issue, { title: 'long title '.repeat(18) })]));
  const { page, summary } = report({ log, cases });
  const words = spoken(page).join(' ').split(/\s+/).length;
  assert.ok(words > 20 && words <= 150, `${words} words`);
  assert.ok(summary.length <= 2000, `${summary.length} characters`);
  assert.equal(stat(page, 'needs-you'), '60');
});

test('the sample report says it is a sample, everywhere', () => {
  const dir = workspace();
  const result = run(dir, '--sample');
  assert.equal(result.status, 0, result.stderr);
  const { page, summary } = readReport(dir, 'sample');
  assert.match(page, /<html\b[^>]*data-sample="true"/);
  assert.match(page, /<title>\s*SAMPLE/);
  assert.match(visible(page), /Sample data\. None of this happened\./i);
  assert.match(spoken(page).join(' '), /sample data/i);
  assert.match(summary, /^SAMPLE DATA/);
  assert.deepEqual(['merged', 'proven', 'first-try', 'lessons', 'needs-you'].map((n) => stat(page, n)), ['4', '6', '3/5', '2', '3']);
});

test('sample mode cannot be pointed at real data or write a real report', () => {
  const dir = setUp({ log: fullNight });
  for (const args of [['--run', RUN], ['--runs-dir', 'runs'], ['--cases-dir', 'case_files'], ['--out', 'morning-report.html'], ['--summary', 'morning-summary.txt']]) {
    assert.equal(run(dir, '--sample', ...args).status, 1, args.join(' '));
  }
  assert.ok(!existsSync(path.join(dir, 'morning-report.html')));
});

test('sample data copied among the real files never reaches a real report', () => {
  const sampleLog = readFileSync(path.join(SAMPLE, 'runs', 'sample-night', 'events.jsonl'), 'utf8');
  const dir = setUp({ log: jsonl([event('17:00', 'issue_received', 101), event('17:01', 'merged', 101)]) + sampleLog });
  cpSync(path.join(SAMPLE, 'case_files'), path.join(dir, 'case_files'), { recursive: true });
  cpSync(path.join(SAMPLE, 'runs', 'sample-night'), path.join(dir, 'runs', 'sample-night'), { recursive: true });

  assert.equal(run(dir, '--run', 'sample-night').status, 1, 'a sample run id is refused');
  assert.equal(run(dir, '--run', RUN).status, 0);
  const { page, summary } = readReport(dir, 'morning');
  assert.doesNotMatch(page + summary, /\[SAMPLE\]|example\.com|None of this happened|data-sample="true"/i);
  assert.equal(stat(page, 'merged'), '1');
  assert.equal(outcome(page, 102), undefined);
  assert.match(sectionText(page, 'data-notes'), /sample/i);
});

test('importing the generator does not run it', async () => {
  const module = await import('../generate.mjs');
  assert.equal(typeof module.generateReport, 'function');
});
