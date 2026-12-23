// Found in the first run on a real bug: Tirion committed its fix, and the crew then saw no change.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { FIXED, ISSUE, TEST_FILE, givesTimeline, makeCrew, makeZoo, stubTirion, writesFix, writesRepro } from './helpers.mjs';

/** A Tirion that commits, changes the branch and tries to push after each edit. */
function eager(...steps) {
  const stub = stubTirion(...steps);
  return {
    calls: stub.calls,
    async ask(prompt, options) {
      const answer = await stub.ask(prompt, options);
      const git = (...args) => execFileSync('git', args, { cwd: options.cwd, stdio: 'pipe', encoding: 'utf8' });
      if (options.mode === 'build') {
        git('checkout', '-q', '-b', `mine-${stub.calls.length}`);
        git('add', '-A');
        git('commit', '-qm', 'my own commit');
        assert.throws(() => git('push', 'origin', 'HEAD:main'));
      }
      return answer;
    },
  };
}

test('a fix that Tirion commits by itself is still found, checked and pushed once', async () => {
  const zoo = makeZoo();
  const crew = makeCrew(zoo, eager(writesRepro, givesTimeline, writesFix));
  assert.equal((await crew.investigate(ISSUE)).verdict, 'confirmed');
  const result = await crew.fix(ISSUE);
  assert.equal(result.ok, true, result.error);
  assert.equal(zoo.show('fix/issue-12:shop.py'), FIXED);
  assert.deepEqual(zoo.branches().sort(), ['fix/issue-12', 'main']);
  assert.doesNotMatch(zoo.show('main:shop.py'), /not values/, 'main is untouched');
});

test('committed edits to other files are undone before the repro test runs', async () => {
  const cheats = { ...writesRepro, files: { ...writesRepro.files, 'shop.py': FIXED } };
  const crew = makeCrew(makeZoo(), eager(cheats));
  assert.equal((await crew.investigate(ISSUE)).verdict, 'confirmed', `${TEST_FILE} runs against the real code`);
});
