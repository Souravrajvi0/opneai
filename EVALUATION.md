# MockMind evaluation handoff

Implementation: a functional Node.js 20+ package under the provisional independent identity `mockmind-local@0.1.0`, prepared for the user-designated repository https://github.com/Souravrajvi0/opneai. No npm publication, external release or deployment was created. Change package identity with `pnpm rename <available-name>` before publication.

## Delivered phases

1. Foundation: strict TypeScript, deterministic core/registry/matching, static and dynamic OpenAI Chat responses, history and unit tests.
2. Advanced mocking: OpenAI Responses, provider SSE lifecycles, cancellation, UTF-8, interruptions, seeded latency/failures, retries, parallel tool calls, structured/invalid output and assertions.
3. Tooling: opt-in recording, versioned local fixtures, atomic exclusive writes, redaction, offline replay, CLI, localhost server and real Vitest/Jest/node:test integration tests.
4. Providers: OpenAI, Anthropic Messages, Gemini generation, plus Groq/Ollama/OpenRouter through their OpenAI-compatible endpoints. Custom adapter registration requires no engine edits.
5. Release preparation: README/API guide, eight example directories, MIT license, contribution/security/conduct/changelog documents, issue/PR templates, GitHub Actions, dual-module declarations, export and tarball verification, package rename script and a performance smoke test.

## Repository structure

```text
mockmind/
  src/
    core/             engine, matcher, registry, history
    providers/        openai, anthropic, gemini, compatible
    transport/        interceptor, local server, recording context
    streaming/        SSE encoding, cancellable stream generator
    recording/        fixtures, recorder/replay, redaction
    simulation/       errors, latency, seeded random
    assertions/
    cli/
    types/
    index.ts
    testing.ts
  tests/
    unit/
    integration/      transports, recording, CLI, package rename
    compatibility/    installed provider SDKs, tools, timeout, cancellation
  examples/           basic, streaming, tool-calling, error-handling,
                      record-replay, vitest, jest, node-test
  scripts/            rename, check-pack, benchmark
  .github/            CI workflow and contribution templates
  dist/               built ESM, CommonJS, CLI and declarations
  coverage/           local HTML and JSON coverage reports
  package.json
  pnpm-lock.yaml
  README.md
  CONTRIBUTING.md
  SECURITY.md
  CHANGELOG.md
  CODE_OF_CONDUCT.md
  LICENSE
```

## Verified locally

Windows, Node.js 24.22.1, pnpm 9.15.9:

- Strict type checking, ESLint and production builds pass.
- 82 Vitest tests pass across 9 files; Jest: 1/1; node:test: 1/1.
- Core: 99.62% lines/statements, 98.26% branches, 100% functions.
- Overall instrumented source: 99.33% lines/statements, 92.70% branches, 100% functions. CLI is exercised through subprocesses and excluded from instrumented coverage.
- `publint` and Are the Types Wrong validate root and `/testing` exports for CommonJS, ESM and bundler resolution.
- Tarball verification checks the file allowlist, installs offline with scripts disabled, executes ESM/CommonJS consumers and the CLI, and runs the generated Node test.
- Frozen-lockfile offline installation passes. Production dependency audit: no known vulnerabilities found at evaluation time.
- Package: approximately 110 KiB compressed and 410 KiB unpacked, 21 files including source maps and declarations; one direct runtime dependency. `pnpm check:pack` reports exact sizes for current metadata.
- Final local smoke benchmark: 1,000 consumed mock requests in 622 ms (about 1,607 requests/second). This is a single-machine sample, not a performance guarantee; `node scripts/benchmark.mjs` reruns it.

CI is configured for Linux/Windows and Node 20/22/24, but has not been executed remotely. Installed SDK versions and dependencies are captured in the lockfile. Compatibility is verified with `openai` 6.x, `@anthropic-ai/sdk` 0.71.x and `@google/genai` 1.x; compatible providers use the OpenAI SDK rather than their native SDKs.

## Install and quick start

```sh
# From an application, using the retained artifact:
npm install C:/Users/soura/mockmind/mockmind-local-0.1.0.tgz openai
```

```js
import OpenAI from 'openai';
import { createMockAI } from 'mockmind-local';

const mock = createMockAI().reply('Hello', 'Hi!');
const client = new OpenAI({ apiKey: 'mock-key', fetch: mock.fetch });
try {
  const result = await client.chat.completions.create({
    model: 'gpt-4o',
    messages: [{ role: 'user', content: 'Hello' }],
  });
  console.log(result.choices[0].message.content); // Hi!
  mock.assert.calledTimes(1);
} finally {
  mock.stop();
}
```

## Limits and remaining publication work

- Text generation subset only. No realtime/audio/images/embeddings, native Ollama API, actual tokenization, automatic tool execution or JSON Schema synthesis/validation.
- One global interceptor per process; isolated fetch instances support concurrent tests. Custom networking stacks may bypass global interception.
- Recording buffers complete responses and requires a trusted explicit live transport. Fixtures require a hard-link-capable trusted directory and store one response per request identity. History is unbounded until cleared.
- Redaction covers known secret fields/formats; custom redaction and fixture review are required for arbitrary secrets or sensitive prose.
- CLI configuration supplies a single fallback; complex rules use the programmatic API. The development server is unauthenticated and defaults to localhost.
- Before npm publication: select/check npm name availability, set maintainer metadata, configure a private security and conduct contact, run the remote CI matrix, review supported SDK versions/dependency licenses and inspect the final tarball. Repository/homepage/bugs metadata targets the user-designated GitHub repository. npm publication remains a separate explicitly authorized action.

The README contains full API semantics, provider references, privacy boundaries, CLI commands and examples. This release is ready for developer evaluation within the stated scope.
