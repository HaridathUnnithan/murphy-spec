import fs from 'node:fs';
import path from 'node:path';
import { SqliteVectorMemoryStore } from '@future-agi/omega-memory';

export function createCrewMemory(config) {
  const ensureDir = () => {
    const dir = path.dirname(config.memoryFile);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  };

  async function useStore(fn) {
    ensureDir();
    const store = await SqliteVectorMemoryStore.open(config.memoryFile, { embedder: null, selector: null });
    try {
      return await fn(store);
    } finally {
      await store.close();
    }
  }

  return {
    async store(lesson, tags = []) {
      return useStore(async (store) => {
        const existing = await store.list();
        const record = existing.find((r) => r.content === lesson);
        if (record) {
          return record.id;
        }
        return await store.put({
          kind: 'procedural',
          scope: 'global',
          content: lesson,
          importance: 5,
          tags,
        });
      });
    },

    async recall(text) {
      if (!fs.existsSync(config.memoryFile)) return [];
      return useStore(async (store) => {
        const results = await store.search({ text, scopes: ['global'], limit: 8 });
        const all = await store.list();

        // Sort all by createdAt descending (newest first)
        const newest = all
          .filter((r) => r.scope === 'global')
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

        const seen = new Set();
        const output = [];

        for (const { record } of results) {
          if (!seen.has(record.content)) {
            seen.add(record.content);
            output.push(record.content);
          }
        }

        for (const record of newest) {
          if (output.length >= 8) break;
          if (!seen.has(record.content)) {
            seen.add(record.content);
            output.push(record.content);
          }
        }

        return output.slice(0, 8);
      });
    },
  };
}
