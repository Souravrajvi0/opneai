import type { Opneai } from './core/engine.js';
/** Works with Vitest/Jest beforeEach/afterEach or node:test hooks. */
export function setupOpneai(
  opneai: Opneai,
  hooks: {
    beforeEach: (callback: () => void) => unknown;
    afterEach: (callback: () => void) => unknown;
  },
): void {
  hooks.beforeEach(() => {
    opneai.reset();
    opneai.start();
  });
  hooks.afterEach(() => {
    opneai.stop();
  });
}
