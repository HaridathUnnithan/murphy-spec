// Shared by the tests of steps 3 and 4: events and cases in the shape that lib/read.mjs returns.

export const at = (time) => Date.parse(`2026-12-23T${time}:00+05:30`);

export function event(time, name, issue = null, extra = {}) {
  return { time: time && at(time), runId: 'night', agent: 'x', issue, event: name, attempt: 1, detail: '', link: '', ...extra };
}

export function caseOf(issue, extra = {}) {
  return {
    issue, title: `Bug ${issue}`, hypotheses: ['idea'], reproTest: 't.py', runs: 5, failures: 5, verdict: 'confirmed', confidence: 0.9,
    timeline: [{ what: 'a', evidence: 'b' }], fixPr: '', gate: 'none', status: 'fixing', ...extra,
  };
}

export function input(events, cases = [], extra = {}) {
  return { runId: 'night', sample: false, events, cases: new Map(cases.map((c) => [c.issue, c])), notes: [], generatedAt: at('23:05'), ...extra };
}

export const night = [
  event('17:00', 'issue_received', 1, { detail: 'coupon wrong', link: 'https://github.com/t/z/issues/1' }),
  event('17:02', 'repro_confirmed', 1, { detail: 'Test failed 5/5 runs' }),
  event('17:04', 'pr_opened', 1, { link: 'https://github.com/t/z/pull/9' }),
  event('17:05', 'gate_failed', 1, { detail: 'S5754' }),
  event('17:06', 'memory_stored', 1, { detail: 'No bare except.' }),
  event('17:09', 'gate_passed', 1),
  event('17:10', 'merged', 1),
  event('17:12', 'issue_received', 2),
  event('17:14', 'repro_intermittent', 2, { detail: 'Test failed 2/5 runs' }),
  event('17:20', 'resumed'),
  event('17:22', 'gate_passed', 2),
  event('17:23', 'merged', 2),
  event('17:25', 'repro_unverified', 3),
  event('17:27', 'needs_human', 4, { detail: 'Too complex' }),
  event('17:29', 'fix_started', 5),
];
