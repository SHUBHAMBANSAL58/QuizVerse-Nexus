import type { QuestionRecord } from '../types/quiz';

export function shuffleQuestionList<T extends QuestionRecord>(
  questions: T[],
  rng: () => number = Math.random,
): T[] {
  const copy = [...questions];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function computeEffectiveTimerSeconds(
  baseMinutes: number,
  extendedTime: boolean,
  expertMode: boolean,
): number {
  const safeMinutes = Math.max(1, Number(baseMinutes) || 15);
  let seconds = safeMinutes * 60;
  if (extendedTime) {
    seconds = Math.round(seconds * 1.5);
  }
  if (expertMode) {
    seconds = Math.max(60, Math.round(seconds * 0.75));
  }
  return seconds;
}

export function computeExpertMultiplier(expertMode: boolean): number {
  return expertMode ? 1.5 : 1;
}

export function isTimeWarningActive(secondsLeft: number): boolean {
  return secondsLeft > 0 && secondsLeft < 60;
}
