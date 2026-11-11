export const QUESTION_MS = 120_000;
export type Question = { id: string; category: string; prompt: string; options: { id: string; text: string }[]; correctOptionId: string; explanation: string };
export type Answer = { questionId: string; optionId: string | null; timedOut: boolean };
export type ShuffleBag = { queue: string[]; recentIds: string[] };
export type QuizState = { stage: 'welcome' | 'question' | 'results'; name: string; index: number; selected: string | null; deadline: number; answers: Answer[]; questions: Question[] };
export const initialState: QuizState = { stage: 'welcome', name: '', index: 0, selected: null, deadline: 0, answers: [], questions: [] };
export type Action =
  | { type: 'start'; name: string; now: number; questions: Question[] }
  | { type: 'select'; questionId: string; optionId: string; now: number }
  | { type: 'submit'; questionId: string; now: number }
  | { type: 'reset' };
export function remainingSeconds(deadline: number, now: number) { return Math.max(0, Math.ceil((deadline - now) / 1000)); }
export function scoreAnswers(answers: Answer[], questions: Question[]) { return answers.filter(a => questions.find(q => q.id === a.questionId)?.correctOptionId === a.optionId).length; }
export function shuffle<T>(items: readonly T[], random = Math.random): T[] {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const otherIndex = Math.floor(random() * (index + 1));
    [result[index], result[otherIndex]] = [result[otherIndex], result[index]];
  }
  return result;
}
export function createShuffleBag(): ShuffleBag {
  return { queue: [], recentIds: [] };
}
export function dealFromShuffleBag(questionBank: Question[], bag: ShuffleBag, random = Math.random, count = 5): { bag: ShuffleBag; questions: Question[] } {
  const protectedIds = new Set(bag.recentIds);
  const refill = () => [
    ...shuffle(questionBank.filter(question => !protectedIds.has(question.id)), random).map(question => question.id),
    ...shuffle(questionBank.filter(question => protectedIds.has(question.id)), random).map(question => question.id),
  ];
  const queue = bag.queue.length >= count ? bag.queue : refill();
  const dealtIds = queue.slice(0, count);
  const byId = new Map(questionBank.map(question => [question.id, question]));
  const questions = dealtIds.map(id => {
    const question = byId.get(id);
    if (!question) throw new Error(`Question ${id} is not in the question bank.`);
    return { ...question, options: shuffle(question.options, random) };
  });
  return {
    questions,
    bag: { queue: queue.slice(count), recentIds: [...bag.recentIds, ...dealtIds].slice(-10) },
  };
}
export function transition(state: QuizState, action: Action): QuizState {
  if (action.type === 'reset') return initialState;
  if (action.type === 'start') return state.stage === 'welcome' && action.name.trim() ? { ...initialState, stage: 'question', name: action.name.trim(), questions: action.questions, deadline: action.now + QUESTION_MS } : state;
  const questions = state.questions;
  if (state.stage !== 'question' || questions[state.index].id !== action.questionId) return state;
  const expired = action.now >= state.deadline;
  if (action.type === 'select') return !expired && questions[state.index].options.some(o => o.id === action.optionId) ? { ...state, selected: action.optionId } : state;
  if (!state.selected && !expired) return state;
  const answers = [...state.answers, { questionId: action.questionId, optionId: state.selected, timedOut: expired }];
  return answers.length === questions.length
    ? { ...state, stage: 'results', selected: null, deadline: 0, answers }
    : { ...state, index: state.index + 1, selected: null, deadline: action.now + QUESTION_MS, answers };
}
