import type { MockAI } from './core/engine.js';
/** Works with Vitest/Jest beforeEach/afterEach or node:test hooks. */
export function setupMockAI(
  mock: MockAI,
  hooks: {
    beforeEach: (callback: () => void) => unknown;
    afterEach: (callback: () => void) => unknown;
  },
): void {
  hooks.beforeEach(() => {
    mock.reset();
    mock.start();
  });
  hooks.afterEach(() => {
    mock.stop();
  });
}
