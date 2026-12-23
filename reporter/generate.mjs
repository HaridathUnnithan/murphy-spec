import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { readEvents, readCases } from './lib/read.mjs';
import { buildModel } from './lib/model.mjs';
import { renderPage } from './lib/page.mjs';
import { chatSummary } from './lib/text.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

class UsageError extends Error {}

function parseArguments(argv) {
  const options = {
    run: { type: 'string' },
    'runs-dir': { type: 'string' },
    'cases-dir': { type: 'string' },
    out: { type: 'string' },
    summary: { type: 'string' },
    sample: { type: 'boolean' }
  };
  return parseArgs({ args: argv, options, strict: true });
}

/** Resolves a path given by the caller and refuses one that leaves the root folder. */
function inside(root, name) {
  const base = path.resolve(root) + path.sep;
  const full = path.resolve(base, name);
  if (!full.startsWith(base)) throw new UsageError(`The path must stay inside ${path.resolve(root)}: ${name}`);
  return full;
}

export function settle(options = {}) {
  let { run, sample, runsDir, casesDir, out, summary } = options;
  const root = options.root ?? process.cwd();

  if (sample) {
    if (run !== undefined || runsDir !== undefined || casesDir !== undefined) {
      throw new UsageError('Sample mode cannot be used with run, runs-dir or cases-dir.');
    }
    if (out !== undefined && path.basename(out).startsWith('morning-')) {
      throw new UsageError('Sample mode output cannot start with morning-');
    }
    if (summary !== undefined && path.basename(summary).startsWith('morning-')) {
      throw new UsageError('Sample mode summary cannot start with morning-');
    }
    runsDir = path.join(HERE, 'sample', 'runs');
    casesDir = path.join(HERE, 'sample', 'case_files');
    run = 'sample-night';
    out = out || 'sample-report.html';
    summary = summary || 'sample-summary.txt';
  } else {
    if (!run) {
      throw new UsageError('--run is required');
    }
    if (typeof run !== 'string' || run.toLowerCase().includes('sample')) {
      throw new UsageError(`Invalid run id: ${run}`);
    }
    if (!/^[\w-]+(?:\.[\w-]+)*$/.test(run)) {
      throw new UsageError(`Invalid run id: ${run}`);
    }
    runsDir = inside(root, runsDir || 'runs');
    casesDir = inside(root, casesDir || 'case_files');
    out = out || 'morning-report.html';
    summary = summary || 'morning-summary.txt';
  }
  return { run, sample: !!sample, runsDir, casesDir, out: inside(root, out), summary: inside(root, summary) };
}

async function readAssets() {
  const cssPath = path.join(HERE, 'assets', 'report.css');
  const scriptPath = path.join(HERE, 'assets', 'report.client.js');
  const fontsDir = path.join(HERE, 'assets', 'fonts');

  const css = await fs.readFile(cssPath, 'utf8');

  let script = '';
  try {
    script = await fs.readFile(scriptPath, 'utf8');
  } catch (err) {
    if (err.code !== 'ENOENT') {
      throw err;
    }
  }

  const fontFiles = [
    { name: 'Playfair Display', file: 'playfair-display-latin-wght-normal.woff2' },
    { name: 'Inter', file: 'inter-latin-wght-normal.woff2' },
    { name: 'JetBrains Mono', file: 'jetbrains-mono-latin-wght-normal.woff2' }
  ];

  const fonts = [];
  for (const font of fontFiles) {
    const buf = await fs.readFile(path.join(fontsDir, font.file));
    fonts.push({ name: font.name, data: buf.toString('base64') });
  }

  return { css, script, fonts };
}

export async function generateReport(options = {}) {
  const settled = settle(options);
  const { run, sample, runsDir, casesDir, out, summary } = settled;

  const eventsPath = path.join(runsDir, run, 'events.jsonl');
  let eventsData;
  try {
    eventsData = await readEvents(eventsPath, { runId: run, sample });
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      throw new UsageError(`No log found for run ${run}`);
    }
    throw err;
  }

  const { cases, notes: caseNotes } = await readCases(casesDir, { sample });
  const allNotes = [...eventsData.notes, ...caseNotes];

  const model = buildModel({
    runId: run,
    sample,
    events: eventsData.events,
    cases,
    notes: allNotes,
    generatedAt: Date.now()
  });

  const { css, script, fonts } = await readAssets();
  const pageHtml = renderPage(model, { css, script, fonts });
  const summaryText = chatSummary(model);

  await writeSafely(out, pageHtml);
  await writeSafely(summary, summaryText);

  return { model, out, summary };
}

async function writeSafely(file, text) {
  const tmpFile = `${file}.${process.pid}.tmp`;
  try {
    await fs.writeFile(tmpFile, text, 'utf8');
    await fs.rename(tmpFile, file);
  } catch (err) {
    await fs.rm(tmpFile, { force: true });
    throw err;
  }
}

export async function main(argv = process.argv.slice(2)) {
  try {
    const parsed = parseArguments(argv);
    const opts = {
      run: parsed.values.run,
      runsDir: parsed.values['runs-dir'],
      casesDir: parsed.values['cases-dir'],
      out: parsed.values.out,
      summary: parsed.values.summary,
      sample: parsed.values.sample
    };
    const res = await generateReport(opts);
    console.log(res.out);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const firstLine = msg.split('\n')[0];
    console.error(firstLine);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
