// A quick check of the browser script. How it moves and sounds still needs a person.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const file = new URL('../assets/report.client.js', import.meta.url);
const script = readFileSync(file, 'utf8');

test('is valid JavaScript', () => {
  const result = spawnSync(process.execPath, ['--check', fileURLToPath(file)], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
});

test('has the agreed features', () => {
  for (const word of ['localStorage', 'startViewTransition', 'IntersectionObserver', 'prefers-reduced-motion', 'speechSynthesis', 'data-theme', 'data-say']) {
    const camel = word.replace(/^data-(\w)/, (_, c) => `dataset.${c}`);
    assert.ok(script.includes(word) || script.includes(camel), word);
  }
  assert.match(script, /try\s*\{/);
});

test('stays safe and offline', () => {
  assert.doesNotMatch(script, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function|\bfetch\(|XMLHttpRequest|WebSocket|<\/script/i);
});
