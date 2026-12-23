import fs from 'node:fs';
import path from 'node:path';
import { FileDurableRunStore, OmegaRuntime, ProviderRegistry, DurableRunController, DurableRunWorker } from '@future-agi/omega-core';

export function createDurable({ config, handlers, sleep, isOver = () => false, now = Date.now, pollIntervalMs = 1000 }) {
  const file = path.join(config.stateDir, 'omega-runs.json');
  let store;
  let controller;
  let dispatched = 0;

  const agentFor = (id) => ({ id, name: id, instructions: 'Runs plain code.', model: 'murphy-plain-code', tools: [] });

  const provider = {
    id: 'murphy-plain-code',
    supports: ['text'],
    billing: 'free',
    async generate(request) {
      const { content } = request.messages.findLast((message) => message.role === 'user');
      const result = await handlers[request.agent.id](JSON.parse(content));
      return { content: JSON.stringify(result ?? {}) };
    }
  };

  function init() {
    if (!fs.existsSync(config.stateDir)) fs.mkdirSync(config.stateDir, { recursive: true });
    store = new FileDurableRunStore(file);
    const runtime = new OmegaRuntime({ providers: new ProviderRegistry().register(provider) });
    controller = new DurableRunController({ runtime, store });
  }

  /** A power cut can leave a damaged file. It is put aside, so that the night can go on. */
  async function open() {
    init();
    try {
      await store.list();
    } catch {
      fs.renameSync(file, `${file}.damaged-${now()}`);
      init();
    }
  }

  async function finish(id) {
    let record = await store.get(id);
    while (['queued', 'running'].includes(record.status)) {
      const worker = new DurableRunWorker({ controller, workerId: 'murphy-shift', maxRuns: 1, pollIntervalMs, idleTimeoutMs: 60_000, recoverStaleAfterMs: config.recoverStaleAfterMs ?? 30_000 });
      await worker.run();
      record = await store.get(id);
    }
    dispatched += 1;
    return record;
  }

  async function waitAfterFailure(failed) {
    const times = failed.map(r => Date.parse(r.endedAt)).sort((a, b) => b - a);
    const wait = failed.length === 1 ? 15 * 60_000 : 60 * 60_000;
    const target = times[0] + wait;
    const delay = target - now();
    if (delay > 0) await sleep(delay);
  }

  async function step(agentId, issue, attempt, extra = {}) {
    if (!store) init();
    const key = `${agentId}/${issue.number}/${attempt}`;
    while (true) {
      const records = (await store.list()).filter(r => r.metadata?.key === key);
      const succeeded = records.find(r => r.status === 'succeeded');
      if (succeeded) return JSON.parse(succeeded.output.content);
      const failed = records.filter(r => ['failed', 'cancelled'].includes(r.status));
      if (failed.length >= 3) return { halted: 'gave-up' };
      if (failed.length > 0) await waitAfterFailure(failed);
      if (isOver()) return { halted: 'night-over' };

      const running = records.find(r => ['queued', 'running'].includes(r.status));
      let record = running;
      if (!record) {
        record = await controller.submit(agentFor(agentId), { input: JSON.stringify({ issue, attempt, ...extra }) }, { metadata: { key } });
      }
      await finish(record.id);
    }
  }

  async function runOnce(agentId) {
    if (!store) init();
    const key = `${agentId}/${now()}`;
    const record = await controller.submit(agentFor(agentId), { input: '{}' }, { metadata: { key } });
    return await finish(record.id);
  }

  async function knownIssues() {
    if (!store) init();
    const records = await store.list();
    const issues = new Map();
    for (const r of records.filter(r => r.metadata?.key?.startsWith('detective/'))) {
      const input = JSON.parse(r.input.input);
      if (input.issue) issues.set(input.issue.number, input.issue);
    }
    return Array.from(issues.values());
  }

  return { open, step, runOnce, knownIssues, dispatchedCount: () => dispatched };
}
