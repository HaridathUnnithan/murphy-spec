import { clock, duration, plural } from './clean.mjs';
import { adviceFor } from './model.mjs';

function longDate(ms) {
  return longDateImported(ms);
}
import { longDate as longDateImported } from './clean.mjs';

function quietHeadline(model) {
  const count = model.events.filter(e => e.event === 'error').length;
  if (count === 0) return 'No issue came in.';
  return `No issue came in, and ${plural(count, 'error')} ${count === 1 ? 'was' : 'were'} logged.`;
}

export function headline(model) {
  const issues = model.issues.length;
  if (issues === 0) {
    if (model.events.length === 0) return 'The log of this night is empty.';
    return quietHeadline(model);
  }
  const merged = model.merged.length;
  let needs;
  if (model.needsYou.length === 0) {
    needs = 'nothing is waiting for you.';
  } else if (model.needsYou.length === 1) {
    needs = '1 needs you.';
  } else {
    needs = `${model.needsYou.length} need you.`;
  }
  return `${plural(issues, 'issue')} came in, ${plural(merged, 'fix', 'fixes')} merged, and ${needs}`;
}

function shorten(text, max) {
  if (!text || text.length <= max) return text;
  const cut = text.substring(0, max);
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace > 0 ? cut.substring(0, lastSpace) : cut) + '\u2026';
}

export function briefing(model) {
  const sentences = ['Good morning.'];
  if (model.sample) {
    sentences.push('This is sample data. None of it happened.');
  }
  sentences.push(headline(model));

  const parts = [];

  model.outages.forEach(o => {
    let s = `The crew went down at ${o.start === null ? 'an unknown time' : clock(o.start)}`;
    if (o.end !== null) {
      s += ` and was back after ${duration(o.end - o.start)}.`;
    } else {
      s += ` and did not come back.`;
    }
    parts.push(s);
  });

  if (model.gates.all.total > 0) {
    parts.push(`${model.gates.all.passed} of ${model.gates.all.total} issues passed the Quality Gate on the first try.`);
  }

  if (model.lessons.length > 0) {
    parts.push(`The crew learned ${plural(model.lessons.length, 'lesson')}.`);
  }

  model.needsYou.forEach(i => {
    const title = shorten(i.title, 60);
    if (!title || title === 'Untitled issue') {
      parts.push(`Issue ${i.number} needs you.`);
    } else {
      parts.push(`Issue ${i.number}, ${title}, needs you.`);
    }
  });

  model.lessons.forEach(l => {
    parts.push(`Lesson: ${shorten(l.text, 100)}`);
  });

  model.merged.forEach(i => {
    const title = shorten(i.title, 60);
    if (!title || title === 'Untitled issue') {
      parts.push(`Issue ${i.number} is fixed and merged.`);
    } else {
      parts.push(`Issue ${i.number}, ${title}, is fixed and merged.`);
    }
  });

  const closing = 'The details are in the report below.';
  const finalSentences = [...sentences];
  let wordCount = finalSentences.join(' ').split(/\s+/).length + closing.split(/\s+/).length;

  for (const part of parts) {
    const words = part.split(/\s+/).length;
    if (wordCount + words <= 150) {
      finalSentences.push(part);
      wordCount += words;
    }
  }
  finalSentences.push(closing);
  return { sentences: finalSentences, seconds: Math.ceil(wordCount / 2.5) };
}

function quiet(text) {
  return text.replace(/@/g, '@\u200B').replace(/</g, '\u2039').replace(/>/g, '\u203A');
}

export function chatSummary(model) {
  const lines = [];
  if (model.sample) {
    lines.push('SAMPLE DATA. None of this happened.');
  }
  lines.push(`Murphy Spec, night shift of ${longDate(model.start ?? model.generatedAt)}`);
  lines.push(headline(model));

  const entries = [];
  model.merged.forEach(i => {
    entries.push(quiet(`Merged: #${i.number} ${shorten(i.title, 80)}${i.pr ? ' ' + i.pr : ''}`));
  });
  model.needsYou.forEach(i => {
    const advice = adviceFor(i);
    entries.push(quiet(`Needs you: #${i.number} ${shorten(i.title, 80)}: ${shorten(advice, 160)}${i.link ? ' ' + i.link : ''}`));
  });

  let currentText = lines.join('\n') + '\n';
  let added = 0;
  for (const entry of entries) {
    if (currentText.length + entry.length + 65 < 1900) {
      currentText += entry + '\n';
      added++;
    } else {
      break;
    }
  }
  if (added < entries.length) {
    currentText += `... and ${entries.length - added} more in the full report.`;
  }
  return currentText;
}
