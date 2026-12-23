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
import { createFix } from './surgeon.mjs';
import { withProject } from './sources.mjs';

export function createCrew(overrides = {}) {
  const config = overrides.config ?? loadConfig();
  if (!config.zooRepo) throw new Error('MURPHY_ZOO_REPO is required (expected owner/repo)');
  const events = overrides.events ?? createEvents(config);
  const tirion = overrides.tirion ?? createTirion(config);
  const github = overrides.github ?? createGitHub(config);
  const memory = overrides.memory ?? createCrewMemory(config);
  const workspace = overrides.workspace ?? createWorkspace(config, 'detective');
  const pytest = overrides.pytest ?? createPytest(config);
  const prompts = overrides.prompts ?? createPrompts(config);
  const comments = overrides.comments ?? createComments(config);

  const investigate = createDetective({ config, tirion: withProject(tirion), github, memory, events, workspace, pytest, prompts, comments });

  const surgeonWorkspace = overrides.surgeonWorkspace ?? createWorkspace(config, 'surgeon');
  const fixer = overrides.fixer ?? overrides.tirion ?? createTirion({ ...config, tirionModels: config.tirionFixModels });
  const fix = createFix({ config, tirion: withProject(tirion), fixer: withProject(fixer), github, memory, events, workspace: surgeonWorkspace, pytest, prompts, comments });

  return { config, tirion, github, memory, events, investigate, fix };
}
