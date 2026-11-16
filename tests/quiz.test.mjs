import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dealQuestionRound, initialState, loadQuestionDeck, PCG32, QuestionDeck, QUESTION_DECK_STORAGE_KEY, questionSetSignature, remainingSeconds, saveQuestionDeck, scoreAnswers, shuffle, transition, QUESTION_MS } from '../src/lib/quiz.ts';

const questions = JSON.parse(readFileSync(new URL('../src/lib/questions.json', import.meta.url), 'utf8').replace(/^\uFEFF/, ''));
const questionIds = questions.map(question => question.id);
function start(deck = QuestionDeck.create(questionIds, 1n)) {
  const round = dealQuestionRound(questions, deck);
  return { deck, state: transition(initialState, { type: 'start', name: '  Alex  ', now: 1000, questions: round }, questions) };
}

test('requires a name and trims it', () => {
  assert.equal(transition(initialState, { type: 'start', name: '  ', now: 0, questions: [] }, questions), initialState);
  assert.equal(start().state.name, 'Alex');
  assert.equal(start().state.deadline, 121000);
});

test('source question bank has thirty complete questions with stable keys', () => {
  assert.equal(questions.length, 30);
  assert.deepEqual(questions.map(q => q.id), Array.from({ length: 30 }, (_, index) => `Q${String(index + 1).padStart(2, '0')}`));
  assert.deepEqual(questions.map(q => q.correctOptionId), ['C','A','A','B','D','A','D','B','A','B','C','C','C','B','B','B','D','B','C','A','D','B','C','B','C','B','D','A','B','A']);
  assert.deepEqual([...new Set(questions.map(q => q.category))], ['Phishing and Social Engineering', 'Passwords and Authentication', 'Devices, Networks and Remote Work', 'Data Handling and Privacy', 'Incidents, Malware and Resilience']);
  for (const q of questions) {
    assert.equal(q.options.length, 4);
    assert.equal(new Set(q.options.map(o => o.id)).size, 4);
    assert.equal('title' in q, false);
    assert.ok(q.prompt.length > 10);
  }
});

test('PCG is deterministic for the same seed and state', () => {
  const one = new PCG32(12345n);
  const two = new PCG32(12345n);
  assert.deepEqual(Array.from({ length: 12 }, () => one.next()), Array.from({ length: 12 }, () => two.next()));
  const restored = PCG32.fromSnapshot(one.snapshot());
  assert.deepEqual(Array.from({ length: 12 }, () => one.next()), Array.from({ length: 12 }, () => restored.next()));
  assert.deepEqual(shuffle(['A', 'B', 'C', 'D'], new PCG32(7n)), shuffle(['A', 'B', 'C', 'D'], new PCG32(7n)));
});

test('deck deals all thirty questions once across six consecutive attempts', () => {
  const deck = QuestionDeck.create(questionIds, 11n);
  const dealt = [];
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const round = dealQuestionRound(questions, deck);
    assert.equal(round.length, 5);
    assert.equal(new Set(round.map(question => question.id)).size, 5);
    dealt.push(...round.map(question => question.id));
  }
  assert.equal(new Set(dealt).size, 30);
  assert.equal(deck.snapshot(questionSetSignature(questions)).queue.length, 0);
});

test('a new deck does not repeat either of the previous two hands', () => {
  const deck = QuestionDeck.create(questionIds, 22n);
  const hands = [];
  for (let attempt = 0; attempt < 7; attempt += 1) {
    hands.push(dealQuestionRound(questions, deck).map(question => question.id));
  }
  const priorTwo = new Set([...hands[4], ...hands[5]]);
  assert.equal(hands[6].some(id => priorTwo.has(id)), false);
});

test('each hand shuffles answer content without changing stable option IDs', () => {
  const attempt = dealQuestionRound(questions, QuestionDeck.create(questionIds, 33n));
  for (const question of attempt) assert.deepEqual([...question.options].sort((a, b) => a.id.localeCompare(b.id)).map(option => option.id), ['A', 'B', 'C', 'D']);
});

test('deck storage resumes after reload and discards malformed or outdated snapshots', () => {
  const values = new Map();
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  const deck = QuestionDeck.create(questionIds, 44n);
  const first = dealQuestionRound(questions, deck).map(question => question.id);
  saveQuestionDeck(questions, deck, storage);
  const resumed = loadQuestionDeck(questions, storage);
  const second = dealQuestionRound(questions, resumed).map(question => question.id);
  assert.equal(second.some(id => first.includes(id)), false);
  storage.setItem(QUESTION_DECK_STORAGE_KEY, '{not json');
  assert.doesNotThrow(() => loadQuestionDeck(questions, storage));
  storage.setItem(QUESTION_DECK_STORAGE_KEY, JSON.stringify({ ...deck.snapshot(questionSetSignature(questions)), version: 0 }));
  assert.doesNotThrow(() => loadQuestionDeck(questions, storage));
});

for (const target of [0, 2, 5]) test(`scores ${target} correct answers and ends only after five`, () => {
  let { state } = start();
  const attempt = state.questions;
  attempt.forEach((question, index) => {
    const option = index < target ? question.correctOptionId : question.options.find(item => item.id !== question.correctOptionId).id;
    state = transition(state, { type: 'select', questionId: question.id, optionId: option, now: 2000 + index }, questions);
    state = transition(state, { type: 'submit', questionId: question.id, now: 2000 + index }, questions);
    assert.equal(state.stage, index === attempt.length - 1 ? 'results' : 'question');
  });
  assert.equal(scoreAnswers(state.answers, attempt), target);
});

test('manual submission requires selection and selection can change', () => {
  let { state } = start();
  const id = state.questions[0].id;
  assert.equal(transition(state, { type: 'submit', questionId: id, now: 2000 }, questions), state);
  state = transition(state, { type: 'select', questionId: id, optionId: 'A', now: 2000 }, questions);
  state = transition(state, { type: 'select', questionId: id, optionId: 'C', now: 2001 }, questions);
  assert.equal(state.selected, 'C');
});

test('timeout uses latest selection and ignores duplicate submissions', () => {
  let { state } = start(); const id = state.questions[0].id;
  state = transition(state, { type: 'select', questionId: id, optionId: 'C', now: 2000 }, questions);
  state = transition(state, { type: 'submit', questionId: id, now: 121000 }, questions);
  assert.deepEqual(state.answers, [{ questionId: id, optionId: 'C', timedOut: true }]);
  assert.equal(state.deadline, 241000);
  assert.equal(transition(state, { type: 'submit', questionId: id, now: 121001 }, questions), state);
});

test('background expiry records unanswered and grants next question full time', () => {
  const now = 900000; const started = start();
  const state = transition(started.state, { type: 'submit', questionId: started.state.questions[0].id, now }, questions);
  assert.equal(state.answers[0].optionId, null);
  assert.equal(scoreAnswers(state.answers, state.questions), 0);
  assert.equal(state.deadline, now + QUESTION_MS);
  assert.equal(state.index, 1);
  assert.equal(remainingSeconds(state.deadline, now), 120);
});

test('reset removes all session data', () => {
  const { state } = start();
  assert.deepEqual(transition(state, { type: 'reset' }, questions), initialState);
});
