# Murphy Spec

> Anything that can go wrong will, so we prove it.

Murphy Spec is an overnight crew of AI agents that turns vague bug reports into
proven fixes. It reproduces each bug with a failing test first, explains how the
bug happens, and only then fixes it. A fix is merged only if the reproduction
test passes and SonarQube's quality gate passes.

Built by Team Semicolon for the WeMakeDevs Night Shift hackathon.

**Status:** under construction. Setup steps and results will be added here.

## AI tools used

- Tirion (Sonar): main coding agent, writes the modules
- Omega (Future AGI): runs the agent crew
- Claude (Anthropic): helper tool for repository setup, specs and acceptance tests

## License

[MIT](LICENSE)
