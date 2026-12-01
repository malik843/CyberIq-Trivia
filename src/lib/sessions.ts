export const SESSION_BANK_VERSION = 1;
export const SESSION_INDEX_KEY = 'identiko-cyber-iq-sessions:index:v1';
export const SESSION_KEY_PREFIX = 'identiko-cyber-iq-session:v1:';
export const SYNC_QUEUE_KEY = 'identiko-cyber-iq-sync-queue:v1';
export const SYNC_META_KEY = 'identiko-cyber-iq-sync-meta:v1';

const BOOTH_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SESSION_ID_PATTERN = /^[A-Z0-9_-]{4,16}$/;
const MAX_QUESTIONS_PER_SESSION = 10;
const MAX_QUESTION_DURATION_MS = 300_000;

export type SessionRecord = {
  id: string;            // short random session ID, also used as the booth code
  t: number;             // finished-at timestamp
  v: number;             // question bank version (so old logs stay readable)
  q: string[];           // dealt question IDs, in order
  a: (number | null)[];  // chosen option index per question, null if unanswered
  ms: number[];          // time taken per question
  s: number;             // score 0-5
  n?: string;            // participant name
};

export type QuestionLike = {
  id: string;
  category: string;
  prompt: string;
  options: readonly { id: string; text: string }[];
  correctOptionId: string;
  explanation: string;
};

export type AnswerLike = {
  questionId: string;
  optionId: string | null;
  timedOut: boolean;
};

export type ReconstructedReviewItem = {
  questionNumber: number;
  questionId: string;
  category: string;
  prompt: string;
  selectedOptionIndex: number | null;
  selectedOptionText: string | null;
  correctOptionIndex: number;
  correctOptionText: string;
  correct: boolean;
  unanswered: boolean;
  durationMs: number;
  learningTip: string;
};

export type StorageLike = Pick<Storage, 'getItem' | 'setItem'> & Partial<Pick<Storage, 'removeItem'>>;

export type SyncMeta = {
  lastSyncedAt: number | null;
  lastError: string | null;
};

export type FlushSyncResult = {
  attempted: number;
  synced: number;
  remaining: number;
  offline: boolean;
  error: string | null;
};

export type StorageHealth = {
  supported: boolean;
  persisted: boolean;
  usageBytes: number | null;
  quotaBytes: number | null;
};

function browserStorage(): StorageLike | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function generateSessionId(length = 6): string {
  const bytes = new Uint8Array(length);
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    let seed = Date.now() ^ Math.floor(Math.random() * 0xffffffff);
    for (let i = 0; i < length; i += 1) {
      seed = Math.imul(seed ^ (seed >>> 15), 2246822507) >>> 0;
      bytes[i] = seed & 0xff;
    }
  }
  let id = '';
  for (let i = 0; i < length; i += 1) {
    id += BOOTH_CODE_ALPHABET[bytes[i] % BOOTH_CODE_ALPHABET.length];
  }
  return id;
}

export function normalizeParticipantName(rawName: string): string {
  return rawName.trim().replace(/\s+/g, ' ').slice(0, 80);
}

export function createSessionRecord(input: {
  id?: string;
  finishedAt: number;
  version?: number;
  dealtQuestions: readonly Pick<QuestionLike, 'id'>[];
  answers: readonly AnswerLike[];
  durationsMs: readonly number[];
  questionBank: readonly QuestionLike[];
  name?: string;
}): SessionRecord {
  const bankById = new Map(input.questionBank.map(question => [question.id, question]));
  const answerByQuestionId = new Map(input.answers.map(answer => [answer.questionId, answer]));
  const q: string[] = [];
  const a: (number | null)[] = [];
  const ms: number[] = [];
  let score = 0;

  for (let index = 0; index < input.dealtQuestions.length; index += 1) {
    const questionId = input.dealtQuestions[index].id;
    const canonical = bankById.get(questionId);
    const answer = answerByQuestionId.get(questionId);
    q.push(questionId);

    let optionIndex: number | null = null;
    if (canonical && answer?.optionId) {
      const idx = canonical.options.findIndex(option => option.id === answer.optionId);
      optionIndex = idx >= 0 ? idx : null;
      if (answer.optionId === canonical.correctOptionId) score += 1;
    }
    a.push(optionIndex);

    const rawDuration = input.durationsMs[index] ?? 0;
    ms.push(Math.max(0, Math.min(MAX_QUESTION_DURATION_MS, Math.round(Number.isFinite(rawDuration) ? rawDuration : 0))));
  }

  const record: SessionRecord = {
    id: (input.id && SESSION_ID_PATTERN.test(input.id) ? input.id : generateSessionId()).toUpperCase(),
    t: Math.round(Number.isFinite(input.finishedAt) ? input.finishedAt : Date.now()),
    v: input.version ?? SESSION_BANK_VERSION,
    q,
    a,
    ms,
    s: score,
  };

  if (input.name) {
    const name = normalizeParticipantName(input.name);
    if (name) record.n = name;
  }

  return record;
}

export function sanitizeSessionRecord(value: unknown): SessionRecord | null {
  if (!value || typeof value !== 'object') return null;
  const candidate = value as Record<string, unknown>;

  if (typeof candidate.id !== 'string' || !SESSION_ID_PATTERN.test(candidate.id)) return null;
  if (typeof candidate.t !== 'number' || !Number.isFinite(candidate.t) || candidate.t <= 0) return null;
  if (typeof candidate.v !== 'number' || !Number.isInteger(candidate.v) || candidate.v < 1) return null;
  if (!Array.isArray(candidate.q) || candidate.q.length === 0 || candidate.q.length > MAX_QUESTIONS_PER_SESSION) return null;
  if (!Array.isArray(candidate.a) || candidate.a.length !== candidate.q.length) return null;
  if (!Array.isArray(candidate.ms) || candidate.ms.length !== candidate.q.length) return null;
  if (typeof candidate.s !== 'number' || !Number.isInteger(candidate.s) || candidate.s < 0 || candidate.s > candidate.q.length) return null;

  const q: string[] = [];
  const a: (number | null)[] = [];
  const ms: number[] = [];

  for (let i = 0; i < candidate.q.length; i += 1) {
    const qId = candidate.q[i];
    if (typeof qId !== 'string' || qId.length === 0 || qId.length > 16) return null;
    q.push(qId);

    const ans = candidate.a[i];
    if (ans !== null && (typeof ans !== 'number' || !Number.isInteger(ans) || ans < 0 || ans > 15)) return null;
    a.push(ans);

    const dur = candidate.ms[i];
    if (typeof dur !== 'number' || !Number.isFinite(dur) || dur < 0 || dur > MAX_QUESTION_DURATION_MS) return null;
    ms.push(Math.round(dur));
  }

  const record: SessionRecord = {
    id: candidate.id,
    t: Math.round(candidate.t),
    v: candidate.v,
    q,
    a,
    ms,
    s: candidate.s,
  };

  if (typeof candidate.n === 'string') {
    const name = normalizeParticipantName(candidate.n);
    if (name) record.n = name;
  }

  return record;
}

export function isValidSessionRecord(value: unknown): value is SessionRecord {
  return sanitizeSessionRecord(value) !== null;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(input: string): Uint8Array {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function encodeSessionFragment(record: SessionRecord): string {
  const clean = sanitizeSessionRecord(record);
  if (!clean) throw new Error('Cannot encode an invalid session record.');
  const json = JSON.stringify(clean);
  const bytes = new TextEncoder().encode(json);
  return bytesToBase64Url(bytes);
}

export function decodeSessionFragment(fragment: string): SessionRecord | null {
  const trimmed = fragment.replace(/^#/, '').trim();
  if (!trimmed || trimmed.length > 2048 || !/^[A-Za-z0-9_-]+$/.test(trimmed)) return null;
  try {
    const bytes = base64UrlToBytes(trimmed);
    const json = new TextDecoder().decode(bytes);
    return sanitizeSessionRecord(JSON.parse(json));
  } catch {
    return null;
  }
}

export function buildSharePath(record: SessionRecord): string {
  return `/r#${encodeSessionFragment(record)}`;
}

export function buildShareUrl(record: SessionRecord, origin: string): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  return `${cleanOrigin}${buildSharePath(record)}`;
}

export function reconstructSessionReview(
  record: SessionRecord,
  questionBank: readonly QuestionLike[],
): ReconstructedReviewItem[] {
  const bankById = new Map(questionBank.map(question => [question.id, question]));
  const items: ReconstructedReviewItem[] = [];

  for (let index = 0; index < record.q.length; index += 1) {
    const questionId = record.q[index];
    const question = bankById.get(questionId);
    if (!question) continue;

    const selectedOptionIndex = record.a[index] ?? null;
    const selectedOption = selectedOptionIndex !== null ? question.options[selectedOptionIndex] ?? null : null;
    const correctOptionIndex = question.options.findIndex(option => option.id === question.correctOptionId);
    const correctOption = correctOptionIndex >= 0 ? question.options[correctOptionIndex] : null;
    const correct = selectedOption !== null && selectedOption.id === question.correctOptionId;

    items.push({
      questionNumber: index + 1,
      questionId,
      category: question.category,
      prompt: question.prompt,
      selectedOptionIndex,
      selectedOptionText: selectedOption?.text ?? null,
      correctOptionIndex,
      correctOptionText: correctOption?.text ?? '',
      correct,
      unanswered: selectedOption === null,
      durationMs: record.ms[index] ?? 0,
      learningTip: question.explanation,
    });
  }

  return items;
}

function readStringArray(key: string, storage: StorageLike | null): string[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === 'string' && item.length > 0);
  } catch {
    return [];
  }
}

function writeJson(key: string, value: unknown, storage: StorageLike | null): void {
  if (!storage) return;
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage may be unavailable or full.
  }
}

export function loadSessionIndex(storage: StorageLike | null = browserStorage()): string[] {
  return readStringArray(SESSION_INDEX_KEY, storage);
}

export function loadSessionRecord(id: string, storage: StorageLike | null = browserStorage()): SessionRecord | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(`${SESSION_KEY_PREFIX}${id}`);
    if (!raw) return null;
    return sanitizeSessionRecord(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function loadAllSessionRecords(storage: StorageLike | null = browserStorage()): SessionRecord[] {
  const index = loadSessionIndex(storage);
  const records: SessionRecord[] = [];
  for (const id of index) {
    const record = loadSessionRecord(id, storage);
    if (record) records.push(record);
  }
  return records;
}

export function loadSyncQueue(storage: StorageLike | null = browserStorage()): string[] {
  return readStringArray(SYNC_QUEUE_KEY, storage);
}

export function loadSyncMeta(storage: StorageLike | null = browserStorage()): SyncMeta {
  if (!storage) return { lastSyncedAt: null, lastError: null };
  try {
    const raw = storage.getItem(SYNC_META_KEY);
    if (!raw) return { lastSyncedAt: null, lastError: null };
    const parsed = JSON.parse(raw) as Partial<SyncMeta>;
    return {
      lastSyncedAt: typeof parsed.lastSyncedAt === 'number' ? parsed.lastSyncedAt : null,
      lastError: typeof parsed.lastError === 'string' ? parsed.lastError : null,
    };
  } catch {
    return { lastSyncedAt: null, lastError: null };
  }
}

export function saveSessionRecord(record: SessionRecord, storage: StorageLike | null = browserStorage()): SessionRecord {
  const clean = sanitizeSessionRecord(record);
  if (!clean) throw new Error('Cannot save an invalid session record.');
  if (!storage) return clean;

  writeJson(`${SESSION_KEY_PREFIX}${clean.id}`, clean, storage);

  const index = loadSessionIndex(storage);
  if (!index.includes(clean.id)) {
    index.push(clean.id);
    writeJson(SESSION_INDEX_KEY, index, storage);
  }

  const queue = loadSyncQueue(storage);
  if (!queue.includes(clean.id)) {
    queue.push(clean.id);
    writeJson(SYNC_QUEUE_KEY, queue, storage);
  }

  return clean;
}

export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) return false;
  try {
    const alreadyPersisted = navigator.storage.persisted ? await navigator.storage.persisted() : false;
    if (alreadyPersisted) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

export async function getStorageHealth(): Promise<StorageHealth> {
  if (typeof navigator === 'undefined' || !navigator.storage) {
    return { supported: false, persisted: false, usageBytes: null, quotaBytes: null };
  }
  try {
    const persisted = navigator.storage.persisted ? await navigator.storage.persisted() : false;
    const estimate = navigator.storage.estimate ? await navigator.storage.estimate() : null;
    return {
      supported: typeof navigator.storage.persist === 'function',
      persisted,
      usageBytes: typeof estimate?.usage === 'number' ? estimate.usage : null,
      quotaBytes: typeof estimate?.quota === 'number' ? estimate.quota : null,
    };
  } catch {
    return { supported: false, persisted: false, usageBytes: null, quotaBytes: null };
  }
}

let activeFlushPromise: Promise<FlushSyncResult> | null = null;

export function flushSyncQueue(options?: {
  storage?: StorageLike | null;
  fetchImpl?: typeof fetch;
  endpoint?: string;
  isOnline?: boolean;
}): Promise<FlushSyncResult> {
  const customCall = Boolean(options?.storage || options?.fetchImpl || options?.endpoint || options?.isOnline !== undefined);
  if (!customCall && activeFlushPromise) return activeFlushPromise;

  const run = async (): Promise<FlushSyncResult> => {
    const storage = options?.storage !== undefined ? options.storage : browserStorage();
    const fetchImpl = options?.fetchImpl ?? (typeof fetch === 'function' ? fetch : null);
    const endpoint = options?.endpoint ?? '/api/sessions';
    const isOnline = options?.isOnline ?? (typeof navigator === 'undefined' ? true : navigator.onLine !== false);

    const queue = loadSyncQueue(storage);
    if (!storage || queue.length === 0) {
      return { attempted: 0, synced: 0, remaining: queue.length, offline: !isOnline, error: null };
    }
    if (!isOnline || !fetchImpl) {
      return { attempted: 0, synced: 0, remaining: queue.length, offline: true, error: 'Offline' };
    }

    let attempted = 0;
    let synced = 0;
    let lastError: string | null = null;
    const remaining: string[] = [];
    let aborted = false;

    for (const id of queue) {
      if (aborted) {
        remaining.push(id);
        continue;
      }

      const record = loadSessionRecord(id, storage);
      if (!record) continue;

      attempted += 1;
      try {
        const response = await fetchImpl(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(record),
        });

        if (response.ok) {
          synced += 1;
        } else if (response.status === 400) {
          // Malformed payload cannot succeed on retry; drop from queue without touching local record.
          lastError = `Rejected session ${id} (${response.status})`;
        } else {
          remaining.push(id);
          lastError = `Server returned ${response.status}`;
          aborted = true;
        }
      } catch (err) {
        remaining.push(id);
        lastError = err instanceof Error ? err.message : 'Network error';
        aborted = true;
      }
    }

    // Re-merge any IDs enqueued concurrently while requests were in flight.
    const latestQueue = loadSyncQueue(storage);
    const processedSet = new Set(queue);
    const newlyAdded = latestQueue.filter(id => !processedSet.has(id));
    const nextQueue = [...remaining, ...newlyAdded];
    writeJson(SYNC_QUEUE_KEY, nextQueue, storage);

    const prevMeta = loadSyncMeta(storage);
    writeJson(
      SYNC_META_KEY,
      {
        lastSyncedAt: synced > 0 ? Date.now() : prevMeta.lastSyncedAt,
        lastError,
      } satisfies SyncMeta,
      storage,
    );

    return {
      attempted,
      synced,
      remaining: nextQueue.length,
      offline: false,
      error: lastError,
    };
  };

  if (customCall) return run();

  activeFlushPromise = run().finally(() => {
    activeFlushPromise = null;
  });
  return activeFlushPromise;
}

export function exportSessionsJson(records: readonly SessionRecord[], exportedAt = new Date()): string {
  return JSON.stringify(
    {
      exportedAt: exportedAt.toISOString(),
      questionBankVersion: SESSION_BANK_VERSION,
      count: records.length,
      sessions: records,
    },
    null,
    2,
  );
}

function escapeCsvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  if (/[",\r\n]/.test(safe)) return `"${safe.replace(/"/g, '""')}"`;
  return safe;
}

export function exportSessionsCsv(records: readonly SessionRecord[]): string {
  const header = ['id', 'finished_at', 'timestamp_ms', 'version', 'score', 'name', 'questions', 'answers', 'durations_ms'];
  const rows = [header.join(',')];
  for (const record of records) {
    rows.push(
      [
        record.id,
        new Date(record.t).toISOString(),
        String(record.t),
        String(record.v),
        String(record.s),
        record.n ?? '',
        record.q.join(';'),
        record.a.map(value => (value === null ? '' : String(value))).join(';'),
        record.ms.join(';'),
      ]
        .map(escapeCsvCell)
        .join(','),
    );
  }
  return rows.join('\r\n');
}
