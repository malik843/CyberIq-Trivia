import test from 'node:test';
import assert from 'node:assert/strict';
import questions from '../src/lib/questions.json' with { type: 'json' };
import {
  initialState,
  QUESTION_MS,
  QuestionDeck,
  dealQuestionRound,
  transition,
} from '../src/lib/quiz.ts';
import {
  SESSION_BANK_VERSION,
  SESSION_INDEX_KEY,
  SESSION_KEY_PREFIX,
  buildSharePath,
  createSessionRecord,
  decodeSessionFragment,
  exportSessionsCsv,
  exportSessionsJson,
  flushSyncQueue,
  loadAllSessionRecords,
  loadSessionIndex,
  loadSessionRecord,
  loadSyncQueue,
  reconstructSessionReview,
  sanitizeSessionRecord,
  saveSessionRecord,
} from '../src/lib/sessions.ts';

function memoryStorage() {
  const map = new Map();
  return {
    map,
    getItem(key) { return map.has(key) ? map.get(key) : null; },
    setItem(key, value) { map.set(key, String(value)); },
    removeItem(key) { map.delete(key); },
  };
}

test('quiz transition tracks per-question durationsMs and finishedAt', () => {
  const round = questions.slice(0, 5);
  let state = transition(initialState, { type: 'start', name: 'Amina Bello', now: 10_000, questions: round });
  assert.equal(state.name, 'Amina Bello');
  assert.equal(state.questionStartedAt, 10_000);

  let now = 10_000;
  for (let i = 0; i < 5; i += 1) {
    now += 4_250;
    state = transition(state, { type: 'select', questionId: round[i].id, optionId: round[i].correctOptionId, now: now - 500 });
    state = transition(state, { type: 'submit', questionId: round[i].id, now });
  }

  assert.equal(state.stage, 'results');
  assert.equal(state.finishedAt, now);
  assert.deepEqual(state.durationsMs, [4250, 4250, 4250, 4250, 4250]);
});

test('createSessionRecord maps shuffled answers to canonical bank indexes, includes name, and stays compact', () => {
  const deck = QuestionDeck.create(questions.map(q => q.id), 42n);
  const dealt = dealQuestionRound(questions, deck);
  const answers = dealt.map((question, idx) => ({
    questionId: question.id,
    optionId: idx === 2 ? null : question.correctOptionId,
    timedOut: idx === 2,
  }));
  const durations = [5120, 8400, QUESTION_MS, 6100, 9050];

  const record = createSessionRecord({
    id: 'K7M4P9',
    finishedAt: 1764536652000,
    dealtQuestions: dealt,
    answers,
    durationsMs: durations,
    questionBank: questions,
    name: '  Amina   Bello  ',
  });

  assert.equal(record.id, 'K7M4P9');
  assert.equal(record.v, SESSION_BANK_VERSION);
  assert.equal(record.s, 4);
  assert.equal(record.n, 'Amina Bello');
  assert.equal('c' in record, false);
  assert.equal(record.a[2], null);

  // Verify canonical index matches questions.json even though dealt options were shuffled
  for (let i = 0; i < dealt.length; i += 1) {
    const canonical = questions.find(q => q.id === dealt[i].id);
    if (i === 2) {
      assert.equal(record.a[i], null);
    } else {
      assert.equal(canonical.options[record.a[i]].id, canonical.correctOptionId);
    }
  }

  const serializedSize = new TextEncoder().encode(JSON.stringify(record)).length;
  assert.ok(serializedSize < 220, `expected compact record < 220 bytes, got ${serializedSize}`);
});

test('stateless fragment codec round-trips UTF-8 names and rejects invalid data', () => {
  const base = createSessionRecord({
    id: 'R9X2Q4',
    finishedAt: 1764536652000,
    dealtQuestions: questions.slice(0, 5),
    answers: questions.slice(0, 5).map(q => ({ questionId: q.id, optionId: q.correctOptionId, timedOut: false })),
    durationsMs: [4000, 5000, 6000, 7000, 8000],
    questionBank: questions,
    name: 'Zoë Adeyemi',
  });

  const path = buildSharePath(base);
  assert.ok(path.startsWith('/r#'));
  assert.equal(path.includes('='), false);
  assert.equal(path.includes('+'), false);
  assert.equal(path.includes('/r#') && !path.slice(3).includes('/'), true);

  const decoded = decodeSessionFragment(path.slice(2));
  assert.deepEqual(decoded, base);
  assert.equal(decoded.n, 'Zoë Adeyemi');

  assert.equal(decodeSessionFragment(''), null);
  assert.equal(decodeSessionFragment('#not-valid-base64!!!'), null);
  assert.equal(sanitizeSessionRecord({ id: 'bad id!', t: 1, v: 1, q: ['Q01'], a: [0], ms: [100], s: 1 }), null);
});

test('reconstructSessionReview rebuilds answers and learning tips from compact record alone', () => {
  const sample = questions.slice(0, 5);
  const wrongOption = sample[1].options.find(o => o.id !== sample[1].correctOptionId);
  const record = createSessionRecord({
    id: 'TIP123',
    finishedAt: 1764536652000,
    dealtQuestions: sample,
    answers: [
      { questionId: sample[0].id, optionId: sample[0].correctOptionId, timedOut: false },
      { questionId: sample[1].id, optionId: wrongOption.id, timedOut: false },
      { questionId: sample[2].id, optionId: null, timedOut: true },
      { questionId: sample[3].id, optionId: sample[3].correctOptionId, timedOut: false },
      { questionId: sample[4].id, optionId: sample[4].correctOptionId, timedOut: false },
    ],
    durationsMs: [3200, 9100, 30000, 4400, 5500],
    questionBank: questions,
    name: 'Ada',
  });

  const review = reconstructSessionReview(record, questions);
  assert.equal(review.length, 5);
  assert.equal(review[0].correct, true);
  assert.equal(review[1].correct, false);
  assert.equal(review[1].selectedOptionText, wrongOption.text);
  assert.equal(review[1].learningTip, sample[1].explanation);
  assert.equal(review[2].unanswered, true);
  assert.equal(review[2].selectedOptionText, null);
  assert.equal(review[2].learningTip, sample[2].explanation);
  const missed = review.filter(item => !item.correct);
  assert.equal(missed.length, 2);
});

test('saveSessionRecord writes one key per session plus a small index and queues sync retries', async () => {
  const storage = memoryStorage();
  const r1 = createSessionRecord({
    id: 'AAA222',
    finishedAt: 1764536650000,
    dealtQuestions: questions.slice(0, 5),
    answers: questions.slice(0, 5).map(q => ({ questionId: q.id, optionId: q.correctOptionId, timedOut: false })),
    durationsMs: [1000, 2000, 3000, 4000, 5000],
    questionBank: questions,
    name: 'Chidi',
  });
  const r2 = createSessionRecord({
    id: 'BBB333',
    finishedAt: 1764536690000,
    dealtQuestions: questions.slice(5, 10),
    answers: questions.slice(5, 10).map(q => ({ questionId: q.id, optionId: q.correctOptionId, timedOut: false })),
    durationsMs: [2000, 2000, 2000, 2000, 2000],
    questionBank: questions,
    name: 'Tunde',
  });

  saveSessionRecord(r1, storage);
  saveSessionRecord(r2, storage);

  // Separate key per session + tiny ID-only index
  assert.ok(storage.map.has(`${SESSION_KEY_PREFIX}AAA222`));
  assert.ok(storage.map.has(`${SESSION_KEY_PREFIX}BBB333`));
  assert.deepEqual(JSON.parse(storage.getItem(SESSION_INDEX_KEY)), ['AAA222', 'BBB333']);
  assert.deepEqual(loadSessionIndex(storage), ['AAA222', 'BBB333']);
  assert.deepEqual(loadSessionRecord('BBB333', storage), r2);
  assert.deepEqual(loadAllSessionRecords(storage), [r1, r2]);
  assert.deepEqual(loadSyncQueue(storage), ['AAA222', 'BBB333']);

  // Offline flush does not send or lose queued IDs
  let calls = 0;
  const offlineResult = await flushSyncQueue({
    storage,
    isOnline: false,
    fetchImpl: async () => { calls += 1; return new Response('{}', { status: 200 }); },
  });
  assert.equal(calls, 0);
  assert.equal(offlineResult.offline, true);
  assert.deepEqual(loadSyncQueue(storage), ['AAA222', 'BBB333']);

  // Network failure on second record keeps remaining queued item for retry
  const postedIds = [];
  const partialResult = await flushSyncQueue({
    storage,
    isOnline: true,
    fetchImpl: async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      postedIds.push(body.id);
      if (body.id === 'AAA222') return new Response(JSON.stringify({ ok: true }), { status: 200 });
      return new Response(JSON.stringify({ ok: false }), { status: 503 });
    },
  });
  assert.deepEqual(postedIds, ['AAA222', 'BBB333']);
  assert.equal(partialResult.synced, 1);
  assert.equal(partialResult.remaining, 1);
  assert.deepEqual(loadSyncQueue(storage), ['BBB333']);

  // Retry succeeds when network recovers
  const retryResult = await flushSyncQueue({
    storage,
    isOnline: true,
    fetchImpl: async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      postedIds.push(body.id);
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    },
  });
  assert.equal(retryResult.synced, 1);
  assert.equal(retryResult.remaining, 0);
  assert.deepEqual(loadSyncQueue(storage), []);
  assert.deepEqual(postedIds, ['AAA222', 'BBB333', 'BBB333']);

  // Export JSON & CSV
  const jsonExport = JSON.parse(exportSessionsJson([r1, r2], new Date('2026-05-01T18:00:00.000Z')));
  assert.equal(jsonExport.count, 2);
  assert.equal(jsonExport.sessions[0].id, 'AAA222');
  assert.equal(jsonExport.sessions[0].n, 'Chidi');
  assert.equal(jsonExport.sessions[1].n, 'Tunde');

  const csv = exportSessionsCsv([r1, r2]);
  const lines = csv.split('\r\n');
  assert.equal(lines.length, 3);
  assert.ok(lines[1].startsWith('AAA222,'));
  assert.ok(lines[1].includes(',Chidi,'));
  assert.ok(lines[2].includes(',Tunde,'));
});
