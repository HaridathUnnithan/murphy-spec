import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { cleanText, cleanLink, plural } from './clean.mjs';

function splitLine(line) {
  if (typeof line !== 'string') {
    return { records: [], damaged: true };
  }
  const trimmed = line.trim();
  if (!trimmed) {
    return { records: [], damaged: false };
  }
  try {
    const obj = JSON.parse(line);
    if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
      if (typeof obj.event === 'string' && obj.event.trim().length > 0) {
        return { records: [obj], damaged: false };
      }
    }
  } catch {}

  const parts = line.split(/(?=\{"(?:ts|run_id|agent|event)":)/);
  const records = [];
  for (const part of parts) {
    if (!part.trim()) continue;
    try {
      const obj = JSON.parse(part);
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
        if (typeof obj.event === 'string' && obj.event.trim().length > 0) {
          records.push(obj);
        }
      }
    } catch {}
  }

  if (records.length > 0) {
    return { records, damaged: true };
  }

  return { records: [], damaged: true };
}

function toTime(ts) {
  if (typeof ts !== 'string' || !ts.trim()) return null;
  let str = ts.trim();
  const hasOffset = /(?:Z|[+-]\d{2}:?\d{2}|[+-]\d{2})$/.test(str);
  if (!hasOffset) {
    str += '+05:30';
  }
  const ms = Date.parse(str);
  return Number.isNaN(ms) ? null : ms;
}

function toIssue(value) {
  if (typeof value === 'number' && Number.isInteger(value)) return value;
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    const num = Number(value.trim());
    return Number.isInteger(num) ? num : null;
  }
  return null;
}

function note(count, one, many) {
  return plural(count, one, many);
}

export function collect(text, { runId, sample = false }) {
  if (typeof text !== 'string') {
    return { rawEvents: [], damagedCount: 0, sampleCount: 0, otherRunCount: 0, copyCount: 0 };
  }
  text = text.replace(/^\uFEFF/, '').replace(/\0/g, '');
  const lines = text.split(/\r?\n/);

  let damagedCount = 0;
  let sampleCount = 0;
  let otherRunCount = 0;
  let copyCount = 0;

  const rawEvents = [];
  const seenJSON = new Set();

  for (const line of lines) {
    if (!line.trim()) continue;
    const { records, damaged } = splitLine(line);
    if (damaged) {
      damagedCount++;
    }
    if (records.length === 0) {
      continue;
    }

    for (const rec of records) {
      if (!rec || typeof rec !== 'object' || Array.isArray(rec)) {
        continue;
      }
      if (typeof rec.event !== 'string' || !rec.event.trim()) {
        continue;
      }

      const recRunId = rec.run_id != null ? String(rec.run_id) : '';
      const isSampleRun = recRunId.toLowerCase().includes('sample');
      if (!sample && isSampleRun) {
        sampleCount++;
        continue;
      }

      if (recRunId !== runId) {
        otherRunCount++;
        continue;
      }

      const jsonStr = JSON.stringify(rec);
      if (seenJSON.has(jsonStr)) {
        copyCount++;
        continue;
      }
      seenJSON.add(jsonStr);

      const time = toTime(rec.ts);
      const agent = cleanText(typeof rec.agent === 'string' ? rec.agent : (rec.agent != null ? String(rec.agent) : ''));
      const issue = toIssue(rec.issue);
      const eventName = typeof rec.event === 'string' ? rec.event : String(rec.event);
      
      let attempt = null;
      if (rec.attempt != null && !Number.isNaN(Number(rec.attempt))) {
        const numAttempt = Number(rec.attempt);
        if (Number.isInteger(numAttempt)) {
          attempt = numAttempt;
        }
      }

      const detail = cleanText(rec.detail, 600);
      const link = cleanLink(rec.link);

      rawEvents.push({
        time,
        runId: recRunId,
        agent,
        issue,
        event: eventName,
        attempt,
        detail,
        link
      });
    }
  }

  return { rawEvents, damagedCount, sampleCount, otherRunCount, copyCount };
}

export function sortEvents(rawEvents) {
  let currentSortKey = -Infinity;
  const eventsWithKey = rawEvents.map((ev, index) => {
    let key;
    if (ev.time != null) {
      key = ev.time;
      currentSortKey = key;
    } else {
      key = currentSortKey;
    }
    return {
      event: ev,
      key,
      pos: index
    };
  });

  eventsWithKey.sort((a, b) => {
    if (a.key !== b.key) {
      return a.key - b.key;
    }
    return a.pos - b.pos;
  });

  return eventsWithKey.map(x => x.event);
}

export function tallyNotes({ damagedCount, sampleCount, otherRunCount, copyCount }) {
  const notes = [];
  if (damagedCount > 0) notes.push(note(damagedCount, 'damaged line was skipped', 'damaged lines were skipped'));
  if (copyCount > 0) notes.push(note(copyCount, 'exact copy of a line was left out', 'exact copies of a line were left out'));
  if (otherRunCount > 0) notes.push(note(otherRunCount, 'line from another run was left out', 'lines from other runs were left out'));
  if (sampleCount > 0) notes.push(note(sampleCount, 'line of sample data was left out', 'lines of sample data were left out'));
  return notes;
}

export function parseEvents(text, options) {
  const tally = collect(text, options);
  const events = sortEvents(tally.rawEvents);
  const notes = tallyNotes(tally);
  return { events, notes };
}

export async function readEvents(file, { runId, sample }) {
  const text = await readFile(file, 'utf8');
  return parseEvents(text, { runId, sample });
}

export function readCase(rawContent, fileIssueNum, entryName, sample) {
  rawContent = rawContent.replace(/^\uFEFF/, '');

  let data;
  try {
    data = JSON.parse(rawContent);
  } catch {
    return { error: `${entryName} could not be read and was left out.` };
  }

  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { error: `${entryName} could not be read and was left out.` };
  }

  const title = typeof data.title === 'string' ? data.title : '';
  if (!sample && title.trim().startsWith('[SAMPLE]')) {
    return { sampleNote: `${entryName} holds sample data and was left out.` };
  }

  const issue = toIssue(data.issue) ?? fileIssueNum;

  let runs = null;
  let failures = null;
  if (Number.isInteger(data.runs) && Number.isInteger(data.failures) && data.runs > 0 && data.failures >= 0 && data.failures <= data.runs) {
    runs = data.runs;
    failures = data.failures;
  }

  let hypotheses = [];
  if (Array.isArray(data.hypotheses)) {
    hypotheses = data.hypotheses.map(h => typeof h === 'string' ? cleanText(h) : '').filter(Boolean);
  }

  let timeline = [];
  if (Array.isArray(data.timeline)) {
    const rawTimeline = data.timeline.filter(t => t && typeof t === 'object' && !Array.isArray(t)).map((t, idx) => ({
      step: Number.isInteger(t.step) ? t.step : null,
      what: typeof t.what === 'string' ? cleanText(t.what) : '',
      evidence: typeof t.evidence === 'string' ? cleanText(t.evidence) : (t.evidence != null ? cleanText(String(t.evidence)) : ''),
      pos: idx
    }));

    rawTimeline.sort((a, b) => {
      const stepA = a.step !== null ? a.step : a.pos;
      const stepB = b.step !== null ? b.step : b.pos;
      if (stepA !== stepB) {
        return stepA - stepB;
      }
      return a.pos - b.pos;
    });

    timeline = rawTimeline.map(t => ({
      what: t.what,
      evidence: t.evidence
    }));
  }

  const reproTest = cleanText(typeof data.repro_test === 'string' ? data.repro_test : (typeof data.reproTest === 'string' ? data.reproTest : ''));
  const verdict = cleanText(typeof data.verdict === 'string' ? data.verdict : '');
  const confidence = typeof data.confidence === 'number' ? data.confidence : null;
  const fixPr = cleanLink(data.fix_pr || data.fixPr);
  const gate = cleanText(typeof data.gate === 'string' ? data.gate : '');
  const status = cleanText(typeof data.status === 'string' ? data.status : '');

  return {
    caseObj: {
      issue,
      title: cleanText(title),
      hypotheses,
      reproTest,
      runs,
      failures,
      verdict,
      confidence,
      timeline,
      fixPr,
      gate,
      status
    }
  };
}

export async function readCases(dir, { sample }) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return {
      cases: new Map(),
      notes: ['The folder case_files was not found. Titles and timelines come from the log only.']
    };
  }

  const cases = new Map();
  const notes = [];

  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const match = entry.name.match(/^issue-(\d+)\.json$/);
    if (!match) continue;
    const fileIssueNum = Number(match[1]);

    const filePath = path.join(dir, entry.name);
    let rawContent;
    try {
      rawContent = await readFile(filePath, 'utf8');
    } catch {
      notes.push(`${entry.name} could not be read and was left out.`);
      continue;
    }

    const res = readCase(rawContent, fileIssueNum, entry.name, sample);
    if (res.error) {
      notes.push(res.error);
      continue;
    }
    if (res.sampleNote) {
      notes.push(res.sampleNote);
      continue;
    }

    cases.set(res.caseObj.issue, res.caseObj);
  }

  return { cases, notes };
}
