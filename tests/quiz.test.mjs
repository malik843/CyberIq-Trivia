import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createShuffleBag, dealFromShuffleBag, initialState, remainingSeconds, scoreAnswers, transition, QUESTION_MS } from '../src/lib/quiz.ts';

const questions = JSON.parse(readFileSync(new URL('../src/lib/questions.json', import.meta.url), 'utf8').replace(/^\uFEFF/, ''));
const firstRandom = () => 0;
function start(bag = createShuffleBag()) {
  const attempt = dealFromShuffleBag(questions, bag, firstRandom);
  return { bag: attempt.bag, state: transition(initialState, { type: 'start', name: '  Alex  ', now: 1000, questions: attempt.questions }, questions) };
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

test('shuffle bag deals all thirty questions once across six consecutive attempts', () => {
  let bag = createShuffleBag();
  const dealt = [];
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const result = dealFromShuffleBag(questions, bag, firstRandom);
    bag = result.bag;
    assert.equal(result.questions.length, 5);
    assert.equal(new Set(result.questions.map(question => question.id)).size, 5);
    dealt.push(...result.questions.map(question => question.id));
  }
  assert.equal(new Set(dealt).size, 30);
  assert.equal(bag.queue.length, 0);
});

test('a new deck does not repeat either of the previous two hands', () => {
  let bag = createShuffleBag();
  const hands = [];
  for (let attempt = 0; attempt < 7; attempt += 1) {
    const result = dealFromShuffleBag(questions, bag, firstRandom);
    bag = result.bag;
    hands.push(result.questions.map(question => question.id));
  }
  const priorTwo = new Set([...hands[4], ...hands[5]]);
  assert.equal(hands[6].some(id => priorTwo.has(id)), false);
});

test('each hand shuffles answer content without changing stable option IDs', () => {
  const increasing = (() => { let current = 0; return () => (current++ % 31) / 31; })();
  const attempt = dealFromShuffleBag(questions, createShuffleBag(), increasing).questions;
  for (const question of attempt) assert.deepEqual([...question.options].sort((a, b) => a.id.localeCompare(b.id)).map(option => option.id), ['A', 'B', 'C', 'D']);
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
