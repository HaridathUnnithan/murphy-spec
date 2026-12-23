import fs from 'node:fs';
import path from 'node:path';

export function checkSteps(root, steps) {
  if (!Array.isArray(steps)) return [];
  const valid = [];
  for (const item of steps) {
    if (!item || typeof item !== 'object') continue;
    const { what, evidence } = item;
    if (typeof what !== 'string' || typeof evidence !== 'string') continue;
    const match = evidence.match(/([\w.\/\\-]+\.py):(\d+)/);
    if (!match) continue;
    let filePath = match[1].replace(/\\/g, '/');
    const lineNum = Number.parseInt(match[2], 10);
    if (!Number.isFinite(lineNum) || lineNum < 1) continue;

    const resolved = path.resolve(root, filePath);
    const rel = path.relative(root, resolved);
    if (rel.startsWith('..') || path.isAbsolute(rel)) continue;

    if (!fs.existsSync(resolved)) continue;
    try {
      const content = fs.readFileSync(resolved, 'utf8');
      const lines = content.split(/\r?\n/);
      if (lineNum <= lines.length) {
        valid.push({ step: valid.length + 1, what, evidence: `${rel.replace(/\\/g, '/')}:${lineNum}` });
      }
    } catch {
      // ignore read errors
    }
  }
  return valid;
}

export function stepsFromTraceback(root, output) {
  if (!output || typeof output !== 'string') return [];
  const rawSteps = [];
  const lines = output.split(/\r?\n/);
  const regex = /^(\S.*\.py):(\d+): ?(.*)$/;

  for (const line of lines) {
    const m = line.match(regex);
    if (m) {
      const [, file, lineStr, rest] = m;
      const normalizedFile = file.replace(/\\/g, '/');
      const evidence = `${normalizedFile}:${lineStr}`;
      const trimmedRest = rest.trim();
      const errMatch = trimmedRest.match(/^([A-Z]\w*(?:Error|Exception|Warning|Failure))\b/);
      const what = errMatch ? `${errMatch[1]} is raised here` : 'The call goes through this line';
      rawSteps.push({ what, evidence });
    }
  }

  // Deduplicate consecutive identical evidence
  const unique = [];
  for (const s of rawSteps) {
    if (unique.length === 0 || unique[unique.length - 1].evidence !== s.evidence) {
      unique.push(s);
    }
  }

  return checkSteps(root, unique);
}
