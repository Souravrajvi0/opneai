# Changelog

## 0.1.0 — 2026-12-24

- Strict TypeScript, ESM/CommonJS exports and declarations; configurable independent package identity.
- Deterministic rules, sequences, dynamic responses, latency, failures and redacted history/assertions.
- OpenAI Chat/Responses, Anthropic Messages, Gemini generation and OpenAI-compatible adapters.
- Provider SSE lifecycles, cancellation, UTF-8, interruptions and streaming tools.
- Explicit opt-in recording, local versioned fixtures, exclusive atomic writes and offline replay.
- CLI initialization/doctor/fixture checks, local mock server and generic test lifecycle hooks.
- Offline SDK, transport, CLI and packaging checks; coverage gates and CI matrix.
- Local mock server accepts a default `createOpneai()` instance; HTTP error bodies follow the matched provider.
- Package identity set to `opneai`.
- Public API, CLI, config filenames and branding renamed from MockMind/mockmind to `opneai`.

Published to npm as `@souravrajvi/opneai@0.1.0` (`opneai` was rejected by npm as too similar to `openai`); the CLI command remains `opneai`.
