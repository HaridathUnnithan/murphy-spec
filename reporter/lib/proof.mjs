// The way of one bug as a line: reported, proven, fixed, passed Sonar, merged.
// A line goes only as far as the log does. A station is filled only if the log has that step.

import { html, clock, plural } from './clean.mjs';

export const STATIONS = ['Reported', 'Proven', 'Fixed', 'Passed Sonar', 'Merged'];

const SONAR = 3;
const LAST = STATIONS.length - 1;
const AFTER_A_FAILED_GATE = new Set(['retried', 'fix_done', 'gate_failed', 'gate_passed']);

const ENDS = {
  merged: { word: 'Merged', shape: '\u2714' },
  needs_human: { word: 'Needs you', shape: '\u25B2' },
  unverified: { word: 'Not reproduced', shape: '\u25CB' },
  unfinished: { word: 'Unfinished', shape: '\u25A0' }
};

const isProven = (issue) => ['confirmed', 'intermittent'].includes(issue.verdict);

/** Whether Sonar refused a fix and the crew then tried again. */
function wasSentBack(events) {
  const failed = events.findIndex(e => e.event === 'gate_failed');
  return failed >= 0 && events.slice(failed + 1).some(e => AFTER_A_FAILED_GATE.has(e.event));
}

function endOf(issue, reached) {
  if (reached === LAST) return LAST;
  // Sonar gave an answer, so the line gets to its station, but the station stays empty.
  if (issue.gate === 'failed' && reached < SONAR) return SONAR;
  return reached + 0.5;
}

/** Facts only: the time of each station that the log confirms, and where the line ends. */
export function journey(issue) {
  const find = (...names) => issue.events.findLast(e => names.includes(e.event)) ?? null;
  const events = [
    issue.events.find(e => e.event === 'issue_received') ?? issue.events[0],
    isProven(issue) ? find('repro_confirmed', 'repro_intermittent') : null,
    find('fix_done'),
    issue.gate === 'passed' ? find('gate_passed') : null,
    issue.outcome === 'merged' ? find('merged') : null
  ];
  const stations = events.map((event, index) => ({ name: STATIONS[index], done: event !== null, time: event?.time ?? null }));
  const reached = stations.findLastIndex(s => s.done);
  return { stations, end: endOf(issue, reached), sentBack: wasSentBack(issue.events) };
}

const percent = (position) => `${(position / LAST) * 100}%`;

function describe({ stations, sentBack }, word) {
  const done = stations.filter(s => s.done).map(s => (s.time === null ? s.name : `${s.name} at ${clock(s.time)}`));
  if (sentBack) done.push('Sent back by Sonar once');
  return `${done.join('. ')}. Result: ${word}.`;
}

/** The line itself. The words for a screen reader stand next to it. */
export function renderProof(issue) {
  const way = journey(issue);
  const outcome = ENDS[issue.outcome] ?? ENDS.unfinished;
  const stops = way.stations.map((station, index) => html`<span class="stop" data-done="${station.done}" style="left:${percent(index)};--at:${index}"><i></i><small>${station.done && station.time !== null ? clock(station.time) : ''}</small></span>`);
  const loop = way.sentBack ? html`<span class="loop" style="left:${percent(SONAR - 1)};width:${percent(1)}"><b>sent back</b></span>` : '';
  return html`<span class="proof" data-outcome="${issue.outcome.replace('_', '-')}">
      <span class="visually-hidden">${describe(way, outcome.word)}</span>
      <span class="proof-track" aria-hidden="true">
        <span class="walked" style="width:${percent(way.end)}"></span>${loop}${stops}
        <span class="proof-end" style="left:${percent(way.end)};--at:${way.end}">${outcome.shape}</span>
      </span>
    </span>`;
}

export function renderStations() {
  return html`<span class="stations" aria-hidden="true">${STATIONS.map((name, index) => html`<span style="left:${percent(index)}">${name}</span>`)}</span>`;
}

function renderRow(issue, index) {
  const outcome = ENDS[issue.outcome] ?? ENDS.unfinished;
  const key = issue.outcome.replace('_', '-');
  return html`
    <li><a class="row" href="#case-${issue.number}" style="--row:${Math.min(index, 12)}">
      <span class="row-title">${issue.title}</span>
      ${renderProof(issue)}
      <span class="badge" data-outcome="${key}">${outcome.word}</span>
    </a></li>`;
}

/** The whole night: one line for every bug. */
export function renderBoard(model) {
  if (model.issues.length === 0) return '';
  const back = model.issues.filter(issue => journey(issue).sentBack).length;
  const loops = back > 0 ? ` A loop is a fix that Sonar sent back (${plural(back, 'bug')}).` : '';
  return html`
  <div class="board">
    <div class="row row-head">${renderStations()}</div>
    <ol>${model.issues.map(renderRow)}</ol>
    <p class="board-note">Every bug has to be proven before it is fixed. Each line stops where the log stops.${loops}</p>
  </div>`;
}
