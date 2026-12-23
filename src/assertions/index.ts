import type { HistoryEntry, Matcher } from '../types/index.js';
import { matches } from '../core/matcher.js';
export function assertions(history: () => HistoryEntry[]) {
  const check = (condition: boolean, message: string) => {
    if (!condition) throw new Error(`MockMind assertion: ${message}`);
  };
  return {
    calledTimes(count: number): void {
      check(
        history().length === count,
        `expected ${count} calls, received ${history().length}`,
      );
    },
    calledWith(match: Matcher): void {
      check(
        history().some((r) => matches(r, match)),
        'no request matched expected fields',
      );
    },
    promptContains(text: string): void {
      check(
        history().some((r) => r.prompt.includes(text)),
        `no prompt contained ${JSON.stringify(text)}`,
      );
    },
    noUnmatchedRequests(): void {
      check(
        !history().some((r) => r.unmatched),
        'unmatched requests were intercepted',
      );
    },
  };
}
