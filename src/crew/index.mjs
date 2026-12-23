import { loadConfig } from './config.mjs';
import { createTirion } from './tirion.mjs';
import { createGitHub } from './github.mjs';
import { createCrewMemory } from './memory.mjs';
import { createEvents } from './events.mjs';
import { createWorkspace } from './workspace.mjs';
import { createPytest } from './pytest.mjs';
import { createPrompts } from './prompts.mjs';
import { createComments } from './comments.mjs';
import { createDetective } from './detective.mjs';

export function createCrew(overrides = {}) {
  const config = overrides.config ?? loadConfig();
  const events = overrides.events ?? createEvents(config);
  const tirion = overrides.tirion ?? createTirion(config);
  const github = overrides.github ?? createGitHub(config);
  const memory = overrides.memory ?? createCrewMemory(config);
  const workspace = overrides.workspace ?? createWorkspace(config, 'detective');
  const pytest = overrides.pytest ?? createPytest(config);
  const prompts = overrides.prompts ?? createPrompts(config);
  const comments = overrides.comments ?? createComments(config);

  const investigate = createDetective({ config, tirion, github, memory, events, workspace, pytest, prompts, comments });

  const fix = async () => {
    return { ok: false, needsHuman: false, retryable: false, error: 'not built yet' };
  };

  return { config, tirion, github, memory, events, investigate, fix };
}
