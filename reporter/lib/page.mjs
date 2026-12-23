import { createHash } from 'node:crypto';
import { html, raw, clock, longDate, duration } from './clean.mjs';
import { eventLabel, adviceFor } from './model.mjs';
import { headline, briefing } from './text.mjs';

/*
  Classes and data attributes used in renderPage:
  - data-sample="true" (on html, only in sample mode)
  - class="sample-banner" role="note"
  - class="top" (header)
  - class="theme-toggle" data-theme-toggle aria-label="..."
  - section id="hero", id="stats", id="needs-you", id="crash-resume", id="what-went-wrong", id="what-the-crew-learned", id="night-timeline", id="voice-briefing", id="cases", id="data-notes"
  - class="card-section" (on sections)
  - class="stat" data-stat="merged|proven|first-try|lessons|needs-you" data-value="..."
  - class="need" data-outcome="needs-human|..."
  - class="outage"
  - class="lane" data-outcome="merged|needs_human|unverified|unfinished"
  - class="track", class="bar" (style="left:...;width:..."), class="down" (style="...")
  - class="full-log" (details), summary, table
  - data-say (on spans in voice-briefing)
  - data-play, data-pause, data-stop, data-voice-status
  - details class="case" id="case-<n>" data-outcome="merged|needs_human|unverified|unfinished", summary, ol class="causal", span class="runs", i class="pass"/"fail"
  - data-count (on stat strong)
*/

const OUTCOMES = {
  merged: { word: 'Merged', shape: '\u2714' },
  needs_human: { word: 'Needs you', shape: '\u25B2' },
  unverified: { word: 'Not reproduced', shape: '\u25CB' },
  unfinished: { word: 'Unfinished', shape: '\u25A0' }
};

function outcomeKey(outcome) {
  return outcome === 'needs_human' ? 'needs-human' : outcome;
}

function link(url, text) {
  if (url && typeof url === 'string' && url.startsWith('https:')) {
    return html`<a href="${url}" rel="noopener noreferrer">${text}</a>`;
  }
  return html`${text}`;
}

function renderHead(model, { css, script, fonts }) {
  let scriptHash = '';
  if (script) {
    const hash = createHash('sha256').update(script).digest('base64');
    scriptHash = ` script-src 'sha256-${hash}';`;
  } else {
    scriptHash = ` script-src 'none';`;
  }

  const csp = `default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data:;${scriptHash}`;
  const title = model.sample ? 'SAMPLE - Morning report' : 'Morning report';
  const htmlAttr = model.sample ? raw(' lang="en" data-sample="true"') : raw(' lang="en"');

  const fontFaces = fonts.map(f => `
@font-face {
  font-family: "${f.name}";
  font-weight: 100 900;
  font-display: swap;
  src: url(data:font/woff2;base64,${f.data}) format("woff2");
}`).join('\n');

  return html`<!doctype html>
<html${htmlAttr}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<title>${title}</title>
<style>
${raw(fontFaces)}
${raw(css)}
</style>
</head>`;
}

function renderHeader(model) {
  return html`
${model.sample ? html`<div class="sample-banner" role="note">Sample data. None of this happened.</div>` : ''}
<header class="top">
  <span>Murphy Spec</span>
  <button type="button" class="theme-toggle" data-theme-toggle aria-label="Switch between light and dark">
    <span>&#9728;</span><span>&#127769;</span>
  </button>
</header>`;
}

function renderHero(model) {
  const start = model.start;
  const end = model.end;
  let dateStr = '';
  let timeStr = '';
  if (start != null) {
    dateStr = longDate(start);
    timeStr = end != null ? `${clock(start)} to ${clock(end)}` : clock(start);
  }

  const headText = headline(model);

  return html`
<section id="hero" class="card-section">
  <h1>Good morning.</h1>
  ${dateStr ? html`<p class="hero-date">${dateStr}</p>` : ''}
  ${timeStr ? html`<p class="hero-hours">${timeStr}</p>` : ''}
  <p class="headline">${headText}</p>
  <button type="button" data-play>Play the briefing</button>
</section>`;
}

function renderStats(model) {
  const gatesStr = `${model.gates.all.passed}/${model.gates.all.total}`;
  return html`
<section id="stats" class="card-section">
  <h2 class="visually-hidden">Stats</h2>
  <div class="stat-grid">
    <article class="stat" data-stat="merged" data-value="${model.merged.length}">
      <strong data-count>${model.merged.length}</strong><span>Merged</span>
    </article>
    <article class="stat" data-stat="proven" data-value="${model.proven.length}">
      <strong data-count>${model.proven.length}</strong><span>Proven</span>
    </article>
    <article class="stat" data-stat="first-try" data-value="${gatesStr}">
      <strong data-count>${gatesStr}</strong><span>Passed first try</span>
    </article>
    <article class="stat" data-stat="lessons" data-value="${model.lessons.length}">
      <strong data-count>${model.lessons.length}</strong><span>Lessons</span>
    </article>
    <article class="stat" data-stat="needs-you" data-value="${model.needsYou.length}">
      <strong data-count>${model.needsYou.length}</strong><span>Needs you</span>
    </article>
  </div>
</section>`;
}

function renderNeedsYou(model) {
  const items = model.needsYou;
  if (items.length === 0) {
    return html`
<section id="needs-you" class="card-section">
  <h2>Needs you</h2>
  <p>Nothing is waiting for you.</p>
</section>`;
  }

  return html`
<section id="needs-you" class="card-section">
  <h2>Needs you</h2>
  <ul class="need-list">
    ${items.map(i => {
      const ok = outcomeKey(i.outcome);
      const oc = OUTCOMES[i.outcome] || OUTCOMES.unfinished;
      const advice = adviceFor(i);
      const title = i.title || 'Untitled issue';
      const issueLink = link(i.link, `#${i.number} ${title}`);
      return html`<li class="need" data-outcome="${ok}"><span class="badge" data-outcome="${ok}"><span class="shape" aria-hidden="true">${oc.shape}</span>${oc.word}</span> <strong>${issueLink}</strong><p>${advice}</p></li>`;
    })}
  </ul>
</section>`;
}

function renderCrashResume(model) {
  const outages = model.outages;
  let outageContent = '';
  if (outages.length === 0) {
    outageContent = html`<p>The log shows no restart.</p>`;
  } else {
    outageContent = html`
<ul>
  ${outages.map(o => {
    let sentence = '';
    if (o.start != null && o.end != null) {
      sentence = `Went down at ${clock(o.start)}, back at ${clock(o.end)}, after ${duration(o.end - o.start)}.`;
    } else if (o.start != null) {
      sentence = `Went down at ${clock(o.start)} and did not come back.`;
    } else if (o.detail) {
      sentence = 'The crew went down at an unknown time.';
    }
    if (o.logged === false) sentence += ' No crash line was written. The time is taken from the last event before the restart.';

    const inFlight = o.inFlight.map(inf => {
      const oc = OUTCOMES[inf.outcome] || OUTCOMES.unfinished;
      return html`<li>#${inf.number} ${inf.title || 'Untitled issue'}: was at "${inf.step}", ended as ${oc.word}</li>`;
    });

    return html`<li><article class="outage"><p>${sentence}${o.detail ? ' ' + o.detail : ''}</p>${inFlight.length > 0 ? html`<p>In progress at that moment:</p><ul>${inFlight}</ul>` : ''}</article></li>`;
  })}
</ul>`;
  }

  const repeatsList = model.repeats.length > 0
    ? html`<ul>${model.repeats.map(r => html`<li>${r}</li>`)}</ul>`
    : html`<p>The log shows no pull request, case comment or merge that was repeated.</p>`;

  const lastLine = model.end != null ? html`<p>The last line in the log is from ${clock(model.end)}.</p>` : '';

  return html`
<section id="crash-resume" class="card-section">
  <h2>Down and back up</h2>
  ${outageContent}
  ${repeatsList}
  ${lastLine}
</section>`;
}

function renderWhatWentWrong(model) {
  const problems = model.problems;
  if (problems.length === 0) {
    return html`
<section id="what-went-wrong" class="card-section">
  <h2>What went wrong</h2>
  <p>Nothing was logged as going wrong.</p>
</section>`;
  }

  const kindWords = {
    error: 'Error',
    gate: 'Gate failed',
    handover: 'Handed over',
    crash: 'Went down',
    silence: 'Silence',
    unfinished: 'Unfinished'
  };

  return html`
<section id="what-went-wrong" class="card-section">
  <h2>What went wrong</h2>
  <ol class="problem-list">
    ${problems.map(p => {
      const timeStr = p.time != null ? clock(p.time) : '';
      const kindWord = kindWords[p.kind] || p.kind;
      const issueRef = p.issue ? html`&#35;${p.issue}` : '';
      const issueLink = p.link ? link(p.link, 'Open') : '';
      return html`<li data-kind="${p.kind}"><time>${timeStr}</time> <span class="badge kind">${kindWord}</span> ${issueRef} ${p.detail} ${issueLink}</li>`;
    })}
  </ol>
</section>`;
}

function renderLessons(model) {
  const lessons = model.lessons;
  const lessonsContent = lessons.length > 0
    ? html`<ul class="lesson-list">${lessons.map(l => html`<li>${l.text} (${l.issue != null ? `issue #${l.issue}` : 'no issue'}${l.time != null ? ', ' + clock(l.time) : ''})</li>`)}</ul>`
    : html`<p>No lesson was stored.</p>`;

  const gates = model.gates;
  let firstTrySection = '';
  if (gates.all.total > 0) {
    const triesHtml = gates.tries.map(t => {
      const shape = t.passed ? '\u2714' : '\u2716';
      const passedAttr = t.passed ? 'true' : 'false';
      return html`<li data-passed="${passedAttr}"><span aria-hidden="true">${shape}</span> #${t.issue} ${t.passed ? 'passed' : 'failed'}</li>`;
    });
    const sentence = `Passed first try: ${gates.all.passed} of ${gates.all.total}.`;
    let beforeAfter = '';
    if (gates.before != null && gates.after != null) {
      beforeAfter = html`<p>Before the first lesson: ${gates.before.passed} of ${gates.before.total}. After it: ${gates.after.passed} of ${gates.after.total}.</p>`;
    }
    firstTrySection = html`
<div>
  <p>First tries:</p>
  <ul class="tries">${triesHtml}</ul>
  <p>${sentence}</p>
  ${beforeAfter}
  <p>This is a small sample and no proof that the memory caused it.</p>
</div>`;
  }
  const recalledSection = renderRecalled(model);

  return html`
<section id="what-the-crew-learned" class="card-section">
  <h2>What the crew learned</h2>
  ${lessonsContent}
  ${recalledSection}
  ${firstTrySection}
</section>`;
}

function renderRecalled(model) {
  const issuesWithRecalled = model.issues.map(issue => {
    const lastRecalled = [...issue.events].reverse().find(e => e.event === 'memory_recalled');
    if (!lastRecalled || !lastRecalled.detail || lastRecalled.detail.startsWith('0 ')) return null;
    return { number: issue.number, detail: lastRecalled.detail };
  }).filter(i => i !== null);

  if (issuesWithRecalled.length === 0) return '';
  return html`<div><h3>Recalled before work started</h3><ul>${issuesWithRecalled.map(i => html`<li>#${i.number}: ${i.detail}</li>`)}</ul></div>`;
}

function renderNightTimeline(model) {
  const start = model.start;
  const end = model.end;
  const durationMs = (start != null && end != null && end > start) ? end - start : 1;

  const validIssues = model.issues.filter(i => i.start != null);

  const lanesHtml = validIssues.map(i => {
    const ok = outcomeKey(i.outcome);
    const oc = OUTCOMES[i.outcome] || OUTCOMES.unfinished;
    const leftPct = Math.max(0, Math.min(100, ((i.start - start) / durationMs) * 100));
    const issueEnd = i.end != null ? i.end : end;
    const widthPct = Math.max(1, Math.min(100 - leftPct, ((issueEnd - i.start) / durationMs) * 100));

    const outagesHtml = model.outages.map(o => {
      if (o.start == null) return '';
      const oStart = o.start;
      const oEnd = o.end != null ? o.end : end;
      if (oEnd <= start || oStart >= end) return '';
      const oLeft = Math.max(0, Math.min(100, ((oStart - start) / durationMs) * 100));
      const oWidth = Math.max(1, Math.min(100 - oLeft, ((oEnd - oStart) / durationMs) * 100));
      return html`<span class="down" style="left:${oLeft.toFixed(1)}%;width:${oWidth.toFixed(1)}%"></span>`;
    });

    const timeRangeStr = `${clock(i.start)} to ${clock(issueEnd)}`;

    return html`
<div class="lane" data-outcome="${ok}">
  <span class="lane-label">#${i.number} ${i.title || 'Untitled issue'}</span>
  <div class="track">
    <span class="bar" style="left:${leftPct.toFixed(1)}%;width:${widthPct.toFixed(1)}%"></span>
    ${outagesHtml}
  </div>
  <span class="lane-outcome badge" data-outcome="${ok}"><span class="shape" aria-hidden="true">${oc.shape}</span>${oc.word}</span>
  <span class="lane-hours">${timeRangeStr}</span>
</div>`;
  });

  const events = model.events;
  const tableRows = events.map(ev => {
    const timeStr = ev.time != null ? clock(ev.time) : '';
    const label = eventLabel(ev.event);
    const issueRef = ev.issue != null ? html`&#35;${ev.issue}` : '';
    const lnk = ev.link ? link(ev.link, 'Open') : '';
    return html`<tr><td>${timeStr}</td><td>${ev.agent}</td><td>${issueRef}</td><td>${label}</td><td>${ev.detail}</td><td>${lnk}</td></tr>`;
  });

  const nothing = events.length === 0 ? 'The log is empty.' : 'No issue came in.';
  const timelineContent = lanesHtml.length > 0 ? lanesHtml : html`<p>${nothing}</p>`;

  const fullLog = events.length === 0
    ? html`<p>The log is empty.</p>`
    : html`
<details class="full-log">
  <summary>Full log (${events.length} events)</summary>
  <div class="table-scroll">
    <table>
      <thead><tr><th>Time</th><th>Agent</th><th>Issue</th><th>Event</th><th>Detail</th><th>Link</th></tr></thead>
      <tbody>${tableRows}</tbody>
    </table>
  </div>
</details>`;

  return html`
<section id="night-timeline" class="card-section">
  <h2>The night at a glance</h2>
  ${timelineContent}
  ${fullLog}
</section>`;
}

function renderVoiceBriefing(model) {
  const briefingData = briefing(model);
  const sentences = briefingData.sentences;
  const seconds = briefingData.seconds;

  return html`
<section id="voice-briefing" class="card-section">
  <h2>Voice briefing</h2>
  <p>${sentences.map(s => html`<span data-say>${s}</span> `)}</p>
  <p>About ${seconds} seconds</p>
  <div>
    <button type="button" data-play>Play</button>
    <button type="button" data-pause>Pause</button>
    <button type="button" data-stop>Stop</button>
  </div>
  <p data-voice-status></p>
</section>`;
}

function renderCases(model) {
  const issues = model.issues;
  if (issues.length === 0) {
    return html`<section id="cases" class="card-section"><h2>Case files</h2><p>No cases.</p></section>`;
  }

  return html`
<section id="cases" class="card-section">
  <h2>Case files</h2>
  ${issues.map(i => {
    const ok = outcomeKey(i.outcome);
    const oc = OUTCOMES[i.outcome] || OUTCOMES.unfinished;
    const title = i.title || 'Untitled issue';

    const reportSection = i.report ? html`<div class="case-part"><h3>What was reported</h3><p>${i.report} ${link(i.link, 'Open the issue')}</p></div>` : html`<div class="case-part"><h3>What was reported</h3><p>The log holds no text for this. ${link(i.link, 'Open the issue')}</p></div>`;

    const hypothesesSection = i.hypotheses.length > 0
      ? html`<div class="case-part"><h3>Hypotheses</h3><ul>${i.hypotheses.map(h => html`<li>${h}</li>`)}</ul></div>`
      : html`<div class="case-part"><h3>Hypotheses</h3><p>None were written down.</p></div>`;

    let runsSection = '';
    if (i.runs != null && i.runs > 0) {
      const maxRuns = Math.min(20, i.runs);
      const fails = i.failures || 0;
      const icons = [];
      for (let r = 0; r < maxRuns; r++) {
        const isFail = r < fails;
        icons.push(html`<i class="${isFail ? 'fail' : 'pass'}">&#9632;</i>`);
      }
      runsSection = html`<div class="case-part"><h3>Test runs</h3><p>Failed ${fails} of ${i.runs} runs <span class="runs">${icons}</span></p></div>`;
    } else {
      runsSection = html`<div class="case-part"><h3>Test runs</h3><p>No test runs were logged.</p></div>`;
    }

    let causalSection = '';
    if (i.timeline.length > 0) {
      causalSection = html`<div class="case-part"><h3>How the bug happens</h3><ol class="causal">${i.timeline.map(t => html`<li class="causal-step"><p>${t.what}</p><code>${t.evidence}</code></li>`)}</ol></div>`;
    } else {
      causalSection = html`<div class="case-part"><h3>How the bug happens</h3><p>No timeline was written.</p></div>`;
    }

    let gateAttr = 'none';
    if (i.gate === 'passed') gateAttr = 'passed';
    else if (i.gate === 'failed') gateAttr = 'failed';
    const gateDisplay = gateAttr === 'none' ? 'not reached' : gateAttr;

    const prSection = i.pr ? html`<div class="case-part"><h3>Pull request</h3><p>${link(i.pr, 'Open the pull request')}</p></div>` : html`<div class="case-part"><h3>Pull request</h3><p>None was opened.</p></div>`;
    const qualityGateSection = html`<div class="case-part"><h3>Quality Gate</h3><p>Quality Gate: <span class="badge gate" data-gate="${gateAttr}">${gateDisplay}</span></p></div>`;
    const statusWord = oc.word;
    const statusSection = html`<div class="case-part"><h3>Status</h3><p>${statusWord}</p></div>`;

    return html`
<details class="case" id="case-${i.number}" data-outcome="${ok}">
  <summary><span class="case-number">&#35;${i.number}</span> <span class="case-title">${title}</span> <span class="badge" data-outcome="${ok}"><span class="shape" aria-hidden="true">${oc.shape}</span>${oc.word}</span></summary>
  <div class="case-body">
    ${reportSection}
    ${hypothesesSection}
    ${runsSection}
    ${causalSection}
    ${prSection}
    ${qualityGateSection}
    ${statusSection}
  </div>
</details>`;
  })}
</section>`;
}

function renderDataNotes(model) {
  if (!model.notes || model.notes.length === 0) return '';
  return html`
<section id="data-notes" class="card-section">
  <h2>Notes about the data</h2>
  <ul>
    ${model.notes.map(n => html`<li>${n}</li>`)}
  </ul>
</section>`;
}

function renderScript(script) {
  if (!script) return '';
  return html`<script>${raw(script)}</script>`;
}

export function renderPage(model, { css, script, fonts }) {
  const head = renderHead(model, { css, script, fonts });
  const header = renderHeader(model);
  const hero = renderHero(model);
  const stats = renderStats(model);
  const needsYou = renderNeedsYou(model);
  const crashResume = renderCrashResume(model);
  const whatWentWrong = renderWhatWentWrong(model);
  const lessons = renderLessons(model);
  const nightTimeline = renderNightTimeline(model);
  const voiceBriefing = renderVoiceBriefing(model);
  const cases = renderCases(model);
  const dataNotes = renderDataNotes(model);
  const scriptTag = renderScript(script);

  return html`${head}
<body>
${header}
<main>
${hero}
${stats}
${needsYou}
${crashResume}
${whatWentWrong}
${lessons}
${nightTimeline}
${voiceBriefing}
${cases}
${dataNotes}
</main>
${scriptTag}
</body>
</html>`.toString();
}
