// A quick check of the stylesheet's rules. How it looks still needs a person.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../assets/report.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

test('uses the agreed colors and fonts', () => {
  const colors = ['#FBF8F1', '#EADFC6', '#C9A227', '#F3E6BD', '#1F1A12', '#7A6F5A', '#06130E', '#0C1F17', '#173628', '#2BD67B', '#123A27', '#E6F2EC', '#8FB3A2'];
  const missing = colors.filter((c) => !css.toLowerCase().includes(c.toLowerCase()));
  assert.deepEqual(missing, []);
  for (const font of ['Playfair Display', 'Inter', 'JetBrains Mono']) assert.ok(css.includes(font), font);
});

test('supports both themes, reduced motion and print', () => {
  assert.match(css, /prefers-color-scheme:\s*dark/);
  assert.match(css, /\[data-theme=["']?dark["']?\]/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /@media[^{]*print/);
  assert.match(css, /:focus-visible/);
});

test('moves only transform and opacity', () => {
  const allowed = /^(?:transform|opacity|none|inherit|initial|unset)$/;
  for (const [, value] of css.matchAll(/[\s;{]transition(?:-property)?:\s*([^;}]+)/g)) {
    const list = value.replace(/\([^)]*\)/g, '').split(',').map((part) => part.trim().split(/\s+/)[0]);
    for (const name of list) assert.match(name, allowed, `transition: ${value}`);
  }
  for (const [, body] of css.matchAll(/@keyframes[^{]+\{((?:[^{}]*\{[^{}]*\})*)/g)) {
    const names = [...body.matchAll(/([\w-]+)\s*:/g)].map((m) => m[1]);
    for (const name of names) assert.match(name, /^(?:transform|opacity|animation-timing-function)$/);
  }
});

test('loads nothing', () => assert.doesNotMatch(css, /@import|url\(\s*["']?(?!data:)/i));
