import type { SessionRecord } from '@/lib/sessions';

const UPSTASH_HASH_KEY = 'identiko:cyber-iq:sessions:v1';
const UPSTASH_ORDER_KEY = 'identiko:cyber-iq:sessions:order:v1';

export type SaveRemoteResult =
  | { configured: false; backend: 'unconfigured' }
  | { configured: true; backend: 'upstash' | 'memory'; created: boolean };

export type RemoteStoreStatus = {
  configured: boolean;
  backend: 'upstash' | 'memory' | 'unconfigured';
  count: number;
};

const globalStore = globalThis as typeof globalThis & {
  __identikoLocalSessionStore?: Map<string, SessionRecord>;
};

function memoryStore(): Map<string, SessionRecord> {
  if (!globalStore.__identikoLocalSessionStore) {
    globalStore.__identikoLocalSessionStore = new Map();
  }
  return globalStore.__identikoLocalSessionStore;
}

function getUpstashConfig(): { url: string; token: string } | null {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (!url || !token) return null;
  return { url: url.replace(/\/+$/, ''), token };
}

async function upstashPipeline(config: { url: string; token: string }, commands: unknown[][]): Promise<{ result?: unknown; error?: string }[]> {
  const response = await fetch(`${config.url}/pipeline`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(commands),
    cache: 'no-store',
  });
  if (!response.ok) {
    throw new Error(`Upstash REST request failed (${response.status})`);
  }
  return (await response.json()) as { result?: unknown; error?: string }[];
}

export async function saveRemoteSession(record: SessionRecord): Promise<SaveRemoteResult> {
  const upstash = getUpstashConfig();
  if (upstash) {
    const results = await upstashPipeline(upstash, [
      ['HSETNX', UPSTASH_HASH_KEY, record.id, JSON.stringify(record)],
      ['ZADD', UPSTASH_ORDER_KEY, 'NX', String(record.t), record.id],
    ]);
    if (results[0]?.error) throw new Error(results[0].error);
    return {
      configured: true,
      backend: 'upstash',
      created: Number(results[0]?.result) === 1,
    };
  }

  if (process.env.VERCEL === '1') {
    return { configured: false, backend: 'unconfigured' };
  }

  const store = memoryStore();
  if (store.has(record.id)) {
    return { configured: true, backend: 'memory', created: false };
  }
  store.set(record.id, record);
  return { configured: true, backend: 'memory', created: true };
}

export async function getRemoteStoreStatus(): Promise<RemoteStoreStatus> {
  const upstash = getUpstashConfig();
  if (upstash) {
    const results = await upstashPipeline(upstash, [['HLEN', UPSTASH_HASH_KEY]]);
    if (results[0]?.error) throw new Error(results[0].error);
    return {
      configured: true,
      backend: 'upstash',
      count: Number(results[0]?.result) || 0,
    };
  }

  if (process.env.VERCEL === '1') {
    return { configured: false, backend: 'unconfigured', count: 0 };
  }

  return {
    configured: true,
    backend: 'memory',
    count: memoryStore().size,
  };
}
