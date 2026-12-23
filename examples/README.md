# Examples

Build the repository first. TypeScript examples can be compiled with your usual TS runner; they import the package through its own exports. None require real API keys.

- `basic/index.ts`: isolated OpenAI text request.
- `streaming/index.ts`: Unicode SSE with timing.
- `tool-calling/index.ts`: two-step tool conversation.
- `error-handling/index.ts`: SDK retry simulation.
- `record-replay/index.ts`: explicit recording/replay factory functions. Recording can make live calls only when you provide the transport yourself.
- `vitest/basic.test.ts`: automatic global teardown, run by the repository suite.
- `jest/basic.test.mjs`: Jest ESM example; run with `pnpm test:jest`.
- `node-test/basic.test.mjs`: run with `node --test examples/node-test/basic.test.mjs`.

The Jest and Node examples use the same framework-independent hook helper. Avoid running global mock instances concurrently inside a process; use injected fetch transports for concurrent tests.
