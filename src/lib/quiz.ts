export const QUESTION_BANK_VERSION = 1;
export const QUESTION_SECONDS = 30;
export const QUESTION_MS = QUESTION_SECONDS * 1000;
export const QUESTIONS_PER_ROUND = 5;
export const QUESTION_COOLDOWN = 10;
const DECK_VERSION = 1;

export type Question = { id: string; category: string; prompt: string; options: { id: string; text: string }[]; correctOptionId: string; explanation: string };
export type Answer = { questionId: string; optionId: string | null; timedOut: boolean };
export type QuizState = {
  stage: 'welcome' | 'question' | 'results';
  name: string;
  index: number;
  selected: string | null;
  questionStartedAt: number;
  deadline: number;
  finishedAt: number;
  durationsMs: number[];
  answers: Answer[];
  questions: Question[];
};
export const initialState: QuizState = {
  stage: 'welcome',
  name: '',
  index: 0,
  selected: null,
  questionStartedAt: 0,
  deadline: 0,
  finishedAt: 0,
  durationsMs: [],
  answers: [],
  questions: [],
};

type PcgSnapshot = { state: string; increment: string };
export type DeckSnapshot = { version: number; questionSetSignature: string; queue: string[]; recentIds: string[]; rng: PcgSnapshot };
type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

export class PCG32 {
  private static readonly MULT = 6364136223846793005n;
  private static readonly MASK = (1n << 64n) - 1n;
  private state = 0n;
  private increment: bigint;

  constructor(seed: bigint, sequence: bigint = 54n) {
    this.increment = ((sequence << 1n) | 1n) & PCG32.MASK;
    this.next();
    this.state = (this.state + seed) & PCG32.MASK;
    this.next();
  }

  static fromSnapshot(snapshot: PcgSnapshot): PCG32 {
    const rng = Object.create(PCG32.prototype) as PCG32;
    rng.state = BigInt(snapshot.state) & PCG32.MASK;
    rng.increment = BigInt(snapshot.increment) & PCG32.MASK;
    if ((rng.increment & 1n) === 0n) throw new Error('PCG increment must be odd.');
    return rng;
  }

  snapshot(): PcgSnapshot {
    return { state: this.state.toString(), increment: this.increment.toString() };
  }

  next(): number {
    const old = this.state;
    this.state = (old * PCG32.MULT + this.increment) & PCG32.MASK;
    const xorshifted = Number((((old >> 18n) ^ old) >> 27n) & 0xffffffffn);
    const rotation = Number(old >> 59n);
    return ((xorshifted >>> rotation) | (xorshifted << (-rotation & 31))) >>> 0;
  }

  nextInt(bound: number): number {
    if (!Number.isInteger(bound) || bound <= 0 || bound > 0x100000000) throw new RangeError('PCG bound must be between 1 and 2^32.');
    const threshold = (0x100000000 - bound) % bound;
    for (;;) {
      const random = this.next();
      if (random >= threshold) return random % bound;
    }
  }
}

export function shuffle<T>(items: readonly T[], rng: PCG32): T[] {
  const shuffled = [...items];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const otherIndex = rng.nextInt(index + 1);
    [shuffled[index], shuffled[otherIndex]] = [shuffled[otherIndex], shuffled[index]];
  }
  return shuffled;
}

function createSeed(): bigint {
  const values = new Uint32Array(2);
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(values);
    return (BigInt(values[0]) << 32n) | BigInt(values[1]);
  }
  const micros = typeof performance === 'undefined' ? 0 : Math.floor(performance.now() * 1000);
  return (BigInt(Date.now()) << 20n) ^ BigInt(micros);
}

export function questionSetSignature(questionBank: readonly Pick<Question, 'id' | 'category' | 'prompt' | 'options' | 'correctOptionId'>[]): string {
  const content = questionBank.map(question => [question.id, question.category, question.prompt, question.correctOptionId, ...question.options.map(option => `${option.id}:${option.text}`)].join('|')).join('||');
  let hash = 2166136261;
  for (let index = 0; index < content.length; index += 1) {
    hash ^= content.charCodeAt(index);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return `fnv1a-${hash.toString(16)}`;
}

export class QuestionDeck {
  private readonly pool: readonly string[];
  private readonly rng: PCG32;
  private queue: string[];
  private recentIds: string[];

  constructor(pool: readonly string[], rng: PCG32, snapshot?: Pick<DeckSnapshot, 'queue' | 'recentIds'>) {
    if (new Set(pool).size !== pool.length || pool.length < QUESTIONS_PER_ROUND) throw new Error('Question deck needs unique IDs and at least one complete round.');
    this.pool = pool;
    this.rng = rng;
    this.queue = snapshot ? [...snapshot.queue] : [];
    this.recentIds = snapshot ? [...snapshot.recentIds].slice(-QUESTION_COOLDOWN) : [];
  }

  static create(pool: readonly string[], seed = createSeed()): QuestionDeck {
    return new QuestionDeck(pool, new PCG32(seed));
  }

  static restore(pool: readonly string[], snapshot: DeckSnapshot, expectedSignature: string): QuestionDeck {
    if (snapshot.version !== DECK_VERSION || snapshot.questionSetSignature !== expectedSignature) throw new Error('Deck snapshot is no longer compatible with this question bank.');
    const knownIds = new Set(pool);
    const entries = [...snapshot.queue, ...snapshot.recentIds];
    if (!entries.every(id => typeof id === 'string' && knownIds.has(id)) || new Set(snapshot.queue).size !== snapshot.queue.length) throw new Error('Deck snapshot has invalid question IDs.');
    return new QuestionDeck(pool, PCG32.fromSnapshot(snapshot.rng), snapshot);
  }

  private refill(): void {
    const leftover = this.queue;
    const leftoverIds = new Set(leftover);
    const recentIds = new Set(this.recentIds);
    const fresh = shuffle(this.pool.filter(id => !leftoverIds.has(id)), this.rng);
    const eligible = fresh.filter(id => !recentIds.has(id));
    const coolingDown = fresh.filter(id => recentIds.has(id));
    this.queue = [...leftover, ...eligible, ...coolingDown];
  }

  deal(): string[] {
    if (this.queue.length < QUESTIONS_PER_ROUND) this.refill();
    const hand = this.queue.splice(0, QUESTIONS_PER_ROUND);
    this.recentIds = [...this.recentIds, ...hand].slice(-QUESTION_COOLDOWN);
    return hand;
  }

  shuffle<T>(items: readonly T[]): T[] {
    return shuffle(items, this.rng);
  }

  snapshot(questionSetSignature: string): DeckSnapshot {
    return { version: DECK_VERSION, questionSetSignature, queue: [...this.queue], recentIds: [...this.recentIds], rng: this.rng.snapshot() };
  }
}

export const QUESTION_DECK_STORAGE_KEY = 'identiko-cyber-iq-question-deck:v1';

function browserStorage(): StorageLike | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function loadQuestionDeck(questionBank: readonly Question[], storage: StorageLike | null = browserStorage()): QuestionDeck {
  const pool = questionBank.map(question => question.id);
  const signature = questionSetSignature(questionBank);
  if (!storage) return QuestionDeck.create(pool);
  try {
    const stored = storage.getItem(QUESTION_DECK_STORAGE_KEY);
    if (!stored) return QuestionDeck.create(pool);
    return QuestionDeck.restore(pool, JSON.parse(stored) as DeckSnapshot, signature);
  } catch {
    return QuestionDeck.create(pool);
  }
}

export function saveQuestionDeck(questionBank: readonly Question[], deck: QuestionDeck, storage: StorageLike | null = browserStorage()): void {
  if (!storage) return;
  try {
    storage.setItem(QUESTION_DECK_STORAGE_KEY, JSON.stringify(deck.snapshot(questionSetSignature(questionBank))));
  } catch {
    // Storage may be disabled or full. The active in-memory deck remains valid.
  }
}

export function dealQuestionRound(questionBank: readonly Question[], deck: QuestionDeck): Question[] {
  const byId = new Map(questionBank.map(question => [question.id, question]));
  return deck.deal().map(id => {
    const question = byId.get(id);
    if (!question) throw new Error(`Question ${id} is not in the question bank.`);
    return { ...question, options: deck.shuffle(question.options) };
  });
}

export type Action =
  | { type: 'start'; name: string; now: number; questions: Question[] }
  | { type: 'select'; questionId: string; optionId: string; now: number }
  | { type: 'submit'; questionId: string; now: number }
  | { type: 'reset' };
export function remainingSeconds(deadline: number, now: number) { return Math.max(0, Math.ceil((deadline - now) / 1000)); }
export function scoreAnswers(answers: Answer[], questions: Question[]) { return answers.filter(answer => questions.find(question => question.id === answer.questionId)?.correctOptionId === answer.optionId).length; }
export function transition(state: QuizState, action: Action): QuizState {
  if (action.type === 'reset') return initialState;
  if (action.type === 'start') {
    return state.stage === 'welcome' && action.name.trim()
      ? {
          ...initialState,
          stage: 'question',
          name: action.name.trim(),
          questions: action.questions,
          questionStartedAt: action.now,
          deadline: action.now + QUESTION_MS,
        }
      : state;
  }
  const questions = state.questions;
  if (state.stage !== 'question' || questions[state.index].id !== action.questionId) return state;
  const expired = action.now >= state.deadline;
  if (action.type === 'select') return !expired && questions[state.index].options.some(option => option.id === action.optionId) ? { ...state, selected: action.optionId } : state;
  if (!state.selected && !expired) return state;
  const elapsedMs = Math.max(0, Math.min(QUESTION_MS, Math.round(action.now - state.questionStartedAt)));
  const durationsMs = [...state.durationsMs, elapsedMs];
  const answers = [...state.answers, { questionId: action.questionId, optionId: state.selected, timedOut: expired }];
  return answers.length === questions.length
    ? { ...state, stage: 'results', selected: null, questionStartedAt: 0, deadline: 0, finishedAt: action.now, durationsMs, answers }
    : { ...state, index: state.index + 1, selected: null, questionStartedAt: action.now, deadline: action.now + QUESTION_MS, durationsMs, answers };
}
