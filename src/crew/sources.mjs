import fs from 'node:fs';
import path from 'node:path';

const MAX_CHARS = 60_000;
const SKIPPED = new Set(['node_modules', '__pycache__']);

function listFiles(root, folder = '') {
  return fs.readdirSync(path.join(root, folder), { withFileTypes: true })
    .filter((entry) => !entry.name.startsWith('.') && !SKIPPED.has(entry.name))
    .flatMap((entry) => {
      const name = path.posix.join(folder, entry.name);
      if (entry.isDirectory()) return listFiles(root, name);
      return entry.isFile() && (name === 'README.md' || name.endsWith('.py')) ? [name] : [];
    });
}

function numbered(text) {
  return text.split('\n').map((line, index) => `${index + 1}| ${line}`).join('\n');
}

/** All of a small project in one text, or '' when it is too long for a prompt. */
export function projectText(root, { lineNumbers = false } = {}) {
  const files = listFiles(root).map((name) => {
    const text = fs.readFileSync(path.join(root, name), 'utf8').replace(/\r\n/g, '\n');
    return `<file path="${name}">\n${lineNumbers ? numbered(text) : text}\n</file>`;
  });
  const all = files.join('\n');
  return all.length > MAX_CHARS ? '' : all;
}

/**
 * Reading files one by one used most of the daily model requests.
 * So the project goes into the prompt, and Tirion can start with its answer.
 */
export function withProject(tirion) {
  return {
    ask(prompt, options) {
      const text = projectText(options.cwd, { lineNumbers: options.mode === 'ask' });
      if (!text) return tirion.ask(prompt, options);
      const rules = options.mode === 'ask'
        ? 'Every line starts with its line number. Answer directly, without using any tool.'
        : 'Do not read or search them again. Make the change, run the test once, and then finish at once with your answer.';
      return tirion.ask(`${prompt}\nThe whole project is below. ${rules}\n${text}\n`, options);
    },
  };
}
