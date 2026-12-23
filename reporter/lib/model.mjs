import { clock, plural } from './clean.mjs';

const OUTCOMES = { merged: 'merged', needs_human: 'needs_human', repro_unverified: 'unverified' };
const LABELS = {
  issue_received: 'Report received',
  memory_recalled: 'Memory checked',
  hypotheses_ready: 'Hypotheses ready',
  repro_test_written: 'Failing test written',
  repro_confirmed: 'Bug confirmed',
  repro_intermittent: 'Bug fails sometimes',
  repro_unverified: 'Could not reproduce',
  case_posted: 'Case posted',
  fix_started: 'Fix started',
  fix_done: 'Fix ready',
  pr_opened: 'Pull request opened',
  gate_passed: 'Quality Gate passed',
  gate_failed: 'Quality Gate failed',
  retried: 'Second try started',
  memory_stored: 'Lesson stored',
  merged: 'Merged',
  needs_human: 'Handed to a human',
  error: 'Error',
  crashed: 'Crew went down',
  resumed: 'Crew resumed',
  idle_check: 'Heartbeat'
};

export function eventLabel(name) {
  if (Object.hasOwn(LABELS, name)) {
    return LABELS[name];
  }
  return name.replace(/_/g, ' ').replace(/^./, (m) => m.toUpperCase());
}

function last(list, test) {
  for (let i = list.length - 1; i >= 0; i--) {
    if (test(list[i])) return list[i];
  }
  return null;
}

function outcomeOf(events) {
  const lastOutcomeEvent = last(events, (e) => Object.hasOwn(OUTCOMES, e.event));
  return lastOutcomeEvent ? OUTCOMES[lastOutcomeEvent.event] : 'unfinished';
}

function countsFrom(events) {
  const e = last(events, (ev) => ['repro_confirmed', 'repro_intermittent', 'repro_unverified'].includes(ev.event));
  if (!e) return { failures: null, runs: null };
  const match = e.detail.match(/\b(\d{1,4})\/(\d{1,4})\b/);
  return match ? { failures: Number.parseInt(match[1], 10), runs: Number.parseInt(match[2], 10) } : { failures: null, runs: null };
}

function verdictOf(events) {
  const e = last(events, (ev) => ev.event.startsWith('repro_'));
  if (!e) return '';
  return e.event.replace('repro_', '');
}

export function buildIssue(number, events, file) {
  const counts = (file && file.runs !== null) ? file : countsFrom(events);
  const firstReceived = events.find(e => e.event === 'issue_received');
  const lastGate = last(events, e => ['gate_passed', 'gate_failed'].includes(e.event));
  const lastPr = last(events, e => e.event === 'pr_opened' && e.link);
  
  const start = events.find(e => e.time !== null)?.time || null;
  const end = [...events].reverse().find(e => e.time !== null)?.time || null;
  const lastStep = events[events.length - 1];

  let gateStatus = '';
  if (lastGate) {
    if (lastGate.event === 'gate_passed') {
      gateStatus = 'passed';
    } else {
      gateStatus = 'failed';
    }
  }

  return {
    number,
    title: file?.title || 'Untitled issue',
    report: firstReceived?.detail || '',
    events,
    hypotheses: file?.hypotheses ?? [],
    reproTest: file?.reproTest ?? '',
    confidence: file?.confidence ?? null,
    timeline: file?.timeline ?? [],
    verdict: verdictOf(events),
    runs: counts.runs,
    failures: counts.failures,
    gate: gateStatus,
    gateLink: lastGate?.link || '',
    pr: lastPr?.link || file?.fixPr || '',
    link: firstReceived?.link || '',
    outcome: outcomeOf(events),
    start,
    end,
    lastStep
  };
}

function inFlightAt(events, issues, position) {
  const list = [];
  issues.forEach(issue => {
    const issueEvents = issue.events;
    const hasBefore = issueEvents.some(ev => events.indexOf(ev) < position);
    const hasOutcomeBefore = issueEvents.some(ev => events.indexOf(ev) < position && Object.hasOwn(OUTCOMES, ev.event));
    if (hasBefore && !hasOutcomeBefore) {
      const priorEvents = issueEvents.filter(ev => events.indexOf(ev) < position);
      const lastEvent = priorEvents[priorEvents.length - 1];
      list.push({ number: issue.number, title: issue.title, step: eventLabel(lastEvent.event), outcome: issue.outcome });
    }
  });
  return list;
}

export function buildOutages(events, issues) {
  const outages = [];
  let open = null;
  const eventIndex = new Map();
  events.forEach((e, idx) => eventIndex.set(e, idx));
  
  events.forEach((e, idx) => {
    if (e.event === 'crashed') {
      if (!open) {
        open = { start: e.time, end: null, length: null, logged: true, detail: e.detail, inFlight: inFlightAt(events, issues, idx) };
      }
    } else if (e.event === 'resumed') {
      if (!open) {
        const prev = last(events.slice(0, idx), ev => ev.time !== null);
        open = { start: prev?.time || e.time, end: null, length: null, logged: false, detail: '', inFlight: inFlightAt(events, issues, idx) };
      }
      open.end = e.time;
      open.length = (open.end != null && open.start != null) ? open.end - open.start : null;
      outages.push(open);
      open = null;
    }
  });
  if (open) {
    if (!open.inFlight || open.inFlight.length === 0) {
      const crashEvent = events.find(e => e.event === 'crashed' && e.time === open.start);
      const crashIdx = crashEvent ? eventIndex.get(crashEvent) : events.length;
      open.inFlight = inFlightAt(events, issues, crashIdx);
    }
    outages.push(open);
  }
  return outages;
}

export function buildGates(events) {
  const tries = [];
  const firstGateIndices = [];
  events.forEach(e => {
    if (['gate_passed', 'gate_failed'].includes(e.event)) {
      if (!tries.find(t => t.issue === e.issue)) {
        tries.push({ issue: e.issue, passed: e.event === 'gate_passed' });
        const firstEvent = events.find(ev => (ev.event === 'gate_passed' || ev.event === 'gate_failed') && ev.issue === e.issue);
        firstGateIndices.push(events.indexOf(firstEvent));
      }
    }
  });
  
  const tally = (list) => ({ passed: list.filter(t => t.passed).length, total: list.length });
  const all = tally(tries);
  
  const turningPointIdx = events.findIndex(e => e.event === 'memory_stored' && events.slice(0, events.indexOf(e)).some(ev => ev.event === 'gate_failed' && ev.issue === e.issue));
  
  let before = null, after = null;
  if (turningPointIdx !== -1) {
    const beforeTries = [];
    const afterTries = [];
    tries.forEach((t, idx) => {
      if (firstGateIndices[idx] < turningPointIdx) {
        beforeTries.push(t);
      } else {
        afterTries.push(t);
      }
    });
    before = tally(beforeTries);
    after = tally(afterTries);
  }
  
  return { tries, all, before, after };
}

export function buildLessons(events) {
  const lessons = [];
  const seen = new Set();
  events.forEach(e => {
    if (e.event === 'memory_stored' && e.detail && !seen.has(e.detail)) {
      lessons.push({ text: e.detail, issue: e.issue, time: e.time });
      seen.add(e.detail);
    }
  });
  return lessons;
}

export function buildRepeats(issues) {
  const repeats = [];
  issues.forEach(i => {
    const prs = new Set(i.events.filter(e => e.event === 'pr_opened' && e.link).map(e => e.link));
    if (prs.size >= 2) repeats.push(`#${i.number} has ${prs.size} different pull requests`);
    
    const cases = i.events.filter(e => e.event === 'case_posted').length;
    if (cases >= 2) repeats.push(`#${i.number}: the case was posted ${cases} times`);
    
    const merged = i.events.filter(e => e.event === 'merged').length;
    if (merged >= 2) repeats.push(`#${i.number} was merged ${merged} times`);
  });
  return repeats;
}

export function buildProblems(events, issues, outages) {
  const problems = [];
  events.forEach((e, idx) => {
    if (e.event === 'error') problems.push({ kind: 'error', time: e.time, issue: e.issue, detail: e.detail || 'An error without a description', link: e.link });
    if (e.event === 'gate_failed') {
      problems.push({ kind: 'gate', time: e.time, issue: e.issue, detail: e.detail || 'The Quality Gate failed', link: e.link });
    }
    if (e.event === 'needs_human') problems.push({ kind: 'handover', time: e.time, issue: e.issue, detail: e.detail || 'Handed to a human', link: e.link });
    
    if (idx > 0 && e.time !== null) {
      const prevWithTime = last(events.slice(0, idx), ev => ev.time !== null);
      if (prevWithTime && (e.time - prevWithTime.time) > 20 * 60000) {
        const earlier = prevWithTime.time;
        const later = e.time;
        const covered = outages.some(o => o.start <= later && (o.end ?? Infinity) >= earlier);
        if (!covered) {
          problems.push({ kind: 'silence', time: earlier, issue: null, detail: `Nothing was logged from ${clock(earlier)} to ${clock(later)}`, link: '' });
        }
      }
    }
  });
  
  outages.forEach(o => {
    problems.push({ kind: 'crash', time: o.start, issue: null, detail: o.detail || 'The crew stopped without a crash line in the log', link: '' });
  });
  
  issues.forEach(i => {
    if (i.outcome === 'unfinished') problems.push({ kind: 'unfinished', time: i.end, issue: i.number, detail: `Not finished. Last step: ${eventLabel(i.lastStep.event)}`, link: i.link });
  });
  
  return problems.sort((a, b) => (a.time || Infinity) - (b.time || Infinity));
}

export function caseNotes(issues, cases) {
  const notes = [];
  issues.forEach(i => {
    const c = cases.get(i.number);
    if (c) {
      if (c.status === 'merged' && i.outcome !== 'merged') notes.push(`The case file of #${i.number} says merged, but the log does not. The log was used.`);
      if (c.gate === 'passed' && i.gate !== 'passed') notes.push(`The case file of #${i.number} says the gate passed, but the log does not. The log was used.`);
    }
  });
  cases.forEach((c, num) => {
    if (!issues.find(i => i.number === num)) notes.push(`The case file of #${num} was left out, because the log never mentions that issue.`);
  });
  return notes;
}

export function buildModel({ runId, sample, events, cases, notes, generatedAt }) {
  const issueNumbers = [...new Set(events.filter(e => e.issue !== null).map(e => e.issue))].sort((a, b) => a - b);
  const issues = issueNumbers.map(num => buildIssue(num, events.filter(e => e.issue === num), cases.get(num)));
  const outages = buildOutages(events, issues);
  const problems = buildProblems(events, issues, outages);
  
  const merged = issues.filter(i => i.outcome === 'merged');
  const proven = issues.filter(i => ['confirmed', 'intermittent'].includes(i.verdict));
  const needsYou = [
    ...issues.filter(i => i.outcome === 'needs_human'),
    ...issues.filter(i => i.outcome === 'unverified'),
    ...issues.filter(i => i.outcome === 'unfinished')
  ];
  
  const times = events.filter(e => e.time !== null).map(e => e.time);
  const start = times.length ? Math.min(...times) : null;
  const end = times.length ? Math.max(...times) : null;

  return {
    runId,
    sample,
    generatedAt,
    events,
    issues,
    notes: [...notes, ...caseNotes(issues, cases)],
    start,
    end,
    outages,
    repeats: buildRepeats(issues),
    gates: buildGates(events),
    problems,
    lessons: buildLessons(events),
    proven,
    merged,
    needsYou
  };
}

export function adviceFor(issue) {
  if (issue.outcome === 'needs_human') {
    const e = last(issue.events, ev => ev.event === 'needs_human');
    return e?.detail || 'The crew tried and could not finish this one, please take over.';
  }
  if (issue.outcome === 'unverified') return 'The crew could not reproduce this. More details from the reporter are needed.';
  if (issue.outcome === 'unfinished') return `The run ended before this was finished. Last step: ${eventLabel(issue.lastStep.event)}.`;
  return '';
}
