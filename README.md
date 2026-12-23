# opneai

**Test your AI applications without spending API credits.**

A small, independently maintained TypeScript library for deterministic LLM tests. Mock existing SDK calls, stream tokens and tool arguments, simulate failures, and replay local fixtures. No API key, network connection, or server is needed in mock mode.

Working brand: **opneai**. Package name: **`opneai`**. This project is independent of AI providers and other similarly named projects. npm availability has not been checked. No npm release has been published.

## Installation

From this repository (Node.js 20+, pnpm 9):

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm pack
# In an application, install the resulting tarball:
npm install /absolute/path/to/opneai-0.1.0.tgz
npm install openai
```

After publication, install `opneai` with your usual package manager. To change the identity **before** publishing:

```sh
pnpm rename @your-scope/your-package
pnpm format
pnpm build
pnpm check:exports
pnpm check:pack
```

The rename command updates package metadata, examples and documentation; the `opneai` executable and working brand remain stable. Check npm availability yourself. There are no publication or release workflows.

## 30-second quick start

```ts
import { createOpneai } from 'opneai';
import OpenAI from 'openai';

const opneai = createOpneai();
opneai.openai.chat.completions.create({
  match: { prompt: 'What is the capital of France?' },
  response: { content: 'Paris' },
});

opneai.start();
try {
  const client = new OpenAI({ apiKey: 'mock-key' });
  const result = await client.chat.completions.create({
    model: 'gpt-4o',
    messages: [{ role: 'user', content: 'What is the capital of France?' }],
  });
  console.log(result.choices[0]?.message.content); // Paris
  opneai.assert.calledTimes(1);
} finally {
  opneai.stop();
}
```

For complete isolation, pass `fetch: opneai.fetch` to your SDK instead of calling `start()`. Isolated transports are usable immediately and refuse every unconfigured URL. Constructing or importing opneai never changes global handlers. `start()` explicitly enables process-wide fetch, Node HTTP/HTTPS, and XMLHttpRequest interception through `@mswjs/interceptors`.

## Features

- Exact, regex, model, full-history, partial-body and predicate matching.
- Sync/async responders, finite rules, deterministic priority and sequences.
- SSE text and tools, Unicode, TTFT, delays, interruption and cancellation.
- HTTP errors, network failures, connection resets, timeouts and seeded randomness.
- Parallel tool calls and multi-step conversations; no tool execution.
- JSON, malformed JSON, raw provider responses and explicit usage counts.
- Redacted history, assertions, lifecycle hooks, local fixtures and localhost server.
- ESM, CommonJS and TypeScript declarations, with one direct runtime dependency.

## Provider compatibility

| Adapter                           | API surface                                | Text/tools | Streaming | Offline SDK verification                               |
| --------------------------------- | ------------------------------------------ | ---------- | --------- | ------------------------------------------------------ |
| `openaiAdapter` (default)         | Chat Completions, Responses                | Yes        | Yes       | `openai` 6.x, including stream accumulation helpers    |
| `anthropicAdapter`                | Messages                                   | Yes        | Yes       | `@anthropic-ai/sdk` 0.71.x, including `finalMessage()` |
| `geminiAdapter`                   | `generateContent`, `streamGenerateContent` | Yes        | Yes       | `@google/genai` 1.x                                    |
| `groqAdapter`                     | OpenAI-compatible `/openai/v1`             | Yes        | Yes       | OpenAI SDK compatibility transport                     |
| `ollamaAdapter`                   | OpenAI-compatible `/v1`                    | Yes        | Yes       | OpenAI SDK compatibility transport                     |
| `openrouterAdapter`               | OpenAI-compatible `/api/v1`                | Yes        | Yes       | OpenAI SDK compatibility transport                     |
| `compatibleAdapter(id, baseURLs)` | Custom OpenAI-compatible base URL          | Yes        | Yes       | OpenAI SDK at a custom test origin                     |

SDK versions are locked in `pnpm-lock.yaml`. These are the installed versions tested, not a claim to support every SDK release. Native Ollama `/api/chat`, provider-specific routing extensions, realtime, images, audio, embeddings, files and agent APIs are outside this release.

Provider response/event formats follow the official [OpenAI Chat reference](https://developers.openai.com/api/reference/resources/chat), [OpenAI Responses streaming guide](https://developers.openai.com/api/docs/guides/streaming-responses), [Claude Messages reference](https://platform.claude.com/docs/en/api/messages), [Claude streaming guide](https://platform.claude.com/docs/en/build-with-claude/streaming) and [Gemini generation reference](https://aistudio.google.com/api-reference/generate-content). Protocol review: December 2026. Tests verify the supported subset, not the entire provider schema.

Configure every additional provider explicitly:

```ts
import { createOpneai, anthropicAdapter, compatibleAdapter } from 'opneai';

const compatible = compatibleAdapter('internal', [
  'https://llm.example.test/v1',
]);
const opneai = createOpneai({
  endpoints: [
    ...anthropicAdapter.baseURLs.map((baseURL) => ({
      baseURL,
      adapter: anthropicAdapter,
    })),
    ...compatible.baseURLs.map((baseURL) => ({ baseURL, adapter: compatible })),
  ],
});
opneai.reply({ provider: 'anthropic', prompt: /hello/i }, 'Hello!');
```

Supplying `endpoints` replaces the default OpenAI endpoint. Matching uses the exact URL origin and a path-segment boundary. The most specific configured base path wins. Unmatched requests inside a configured base path fail closed; unrelated global HTTP traffic passes through untouched. This is a mocking library, not a general network sandbox: raw sockets, custom Undici dispatchers and cached transports that bypass the interception library require `opneai.fetch` or separate network controls.

## API reference and matching

```ts
const opneai = createOpneai({ seed: 42 });
opneai.reply('Hello', 'Hello! How can I help you?');
opneai.reply(/weather/i, async (request) => ({
  content: `Sunny in ${request.model}`,
}));
opneai.reply(
  { model: /gpt/, body: { temperature: 0 } },
  { json: { answer: 42 } },
);
opneai.reply((request) => request.messages.length > 4, 'Long conversation');
opneai.fallback('Default reply');
opneai.add({
  id: 'once',
  match: 'special',
  response: 'One time',
  priority: 10,
  times: 1,
});
```

Rules use descending numeric `priority`, then earliest registration. Default priority is zero; `fallback` uses −1,000,000. Exact and regex rules have equal priority; no implicit specificity heuristic applies. A matched rule consumes its `times` slot before the callback runs, including failed callbacks. A probabilistic error rule still consumes the request when it produces a success. Register a higher-priority error rule when needed ahead of a fallback.

`Matcher` accepts a string, RegExp, predicate or object. Object fields combine with AND: `prompt`, `model`, `provider`, `endpoint`, `messages`, `body`, `predicate`. Prompt is the latest user message's text (or string Responses input). Text blocks concatenate; tool results are retained in `messages` and `body`. `body` is recursive partial matching; arrays require equal length and match each item recursively. `messages` follows the same array rule. Regex state never leaks across calls. Matchers and callbacks receive the original in-memory request; history receives a redacted copy.

`opneai.openai.chat.completions.create(rule)` and `opneai.openai.responses.create(rule)` register rules scoped to the OpenAI provider and relative endpoint. For compatible providers, use `reply({ provider: 'groq', ... }, ...)`.

| Method                                              | Behavior                                               |
| --------------------------------------------------- | ------------------------------------------------------ |
| `reply(match, responder)`                           | Register static string/object or sync/async callback   |
| `add({ match?, response, priority?, times?, id? })` | Full rule control; `times` must be positive            |
| `fallback(responder)`                               | Low-priority default                                   |
| `sequence(responders, options?)`                    | Reserve successive responses in arrival order          |
| `stream(responseAndStreamOptions, match?)`          | Register a streaming-capable response                  |
| `toolCall(toolOrArray, match?)`                     | Register tool calls without executing tools            |
| `error(kind, options?)`                             | Register a failure simulation                          |
| `latency(millisecondsOrRange)`                      | Set response-header latency                            |
| `start()` / `stop()`                                | Enable/restore global interception; both idempotent    |
| `fetch(input, init?)`                               | Isolated fetch-compatible transport, no start required |
| `history()` / `lastRequest()`                       | Defensive copies of redacted history                   |
| `callCount()` / `clearHistory()`                    | Count/clear intercepted calls                          |
| `reset()`                                           | Stop, clear history/rules/latency, rewind seed and IDs |

Only one global opneai instance can be active in a process. Multiple isolated instances can run concurrently. `stop()` aborts pending simulated work but keeps rules/history; `reset()` clears them. Always use teardown, including when an assertion fails. Consume or cancel response bodies so request resources and final durations can be released.

### Sequences and tool conversations

```ts
opneai.sequence(
  [
    {
      toolCalls: [
        {
          id: 'call_weather',
          name: 'get_weather',
          arguments: { city: 'London' },
        },
      ],
    },
    { content: 'It is sunny in London.' },
  ],
  { match: { model: 'gpt-4o' }, exhausted: 'error' },
);
```

Exhaustion defaults to an error; alternatives are `'repeat-last'` and `'cycle'`. Sequence order is reserved before async callbacks resolve. Your application executes the tool and submits its result in a subsequent request. Match tool outputs with `body` or a predicate when you need a strict multi-step protocol.

### Streaming

```ts
opneai.stream({
  content: 'Hello, how can I help you? 🌍',
  chunkSize: 3,
  timeToFirstToken: 100,
  delay: 25,
  // interruptAfter: 4, // fail after four SSE events
});

const client = new OpenAI({ apiKey: 'mock-key', fetch: opneai.fetch });
const stream = await client.chat.completions.create({
  model: 'gpt-4o',
  messages: [{ role: 'user', content: 'Hi' }],
  stream: true,
});
for await (const chunk of stream)
  console.log(chunk.choices[0]?.delta.content ?? '');
```

The request must enable streaming (`stream: true`, or Gemini's streaming endpoint). All response rules can stream; `stream()` configures timing/chunking. `chunkSize` counts Unicode code points, not bytes or model tokens; TTFT applies to the first SSE event, which may contain metadata. Delay applies between SSE events, including completion events. `interruptAfter` counts events, not tokens. AbortSignals, response-body cancellation, and SDK stream abort are supported. Chat ends with a finish chunk and `[DONE]`; Responses, Anthropic and Gemini use their own event sequences. Provider tool arguments stream as deltas. Usage defaults to zero, and must be supplied explicitly for token accounting tests.

### Tool calling and structured outputs

```ts
opneai.toolCall([
  { id: 'call_weather', name: 'get_weather', arguments: { city: 'London' } },
  { id: 'call_time', name: 'get_time', arguments: {} },
]);

// In separate tests or after reset:
opneai.reply('JSON', {
  json: { answer: 42 },
  usage: { inputTokens: 10, outputTokens: 5 },
});
opneai.reply('Invalid JSON', { content: '{broken' });
opneai.reply('Invalid shape', { json: { answer: 'wrong type' } });
```

Provide a string `arguments` to deliberately return malformed tool JSON on OpenAI APIs. Anthropic/Gemini tool arguments use their native object shapes. JSON schemas in requests are preserved and matchable; opneai does not generate schema-valid values or validate your supplied outputs. This intentionally allows missing fields, incorrect types and invalid JSON for recovery tests. `{ raw: providerObject, status?, headers? }` bypasses response construction for non-streaming edge cases; raw streaming is not supported.

### Failures, retries and latency

```ts
opneai.error('rate_limit', { times: 2, headers: { 'retry-after-ms': '1' } });
opneai.fallback('The third attempt succeeds');
opneai.latency({ min: 200, max: 1000 });
```

Kinds: `rate_limit` (429), `authentication` (401), `forbidden` (403), `not_found` (404), `context_length_exceeded` (400), `server_error` (500), `unavailable` (503), `network`, `connection_reset`, `timeout`. Override HTTP status with `status: 400 | 401 | 403 | 404 | 429 | 500 | 503` (other valid error statuses also work), plus `message`, `headers`, `match`, `times` and `probability` in [0, 1]. 429 defaults to `Retry-After: 0`. Network errors reject fetch; connection-reset errors carry an `ECONNRESET` cause. Timeout rejects with `TimeoutError` after `timeoutMs` (default 100). Test real SDK timeouts with latency exceeding the SDK's timeout and its AbortSignal. Error bodies follow the matched provider: OpenAI-style `{ error: { message, type, code } }`, Anthropic `{ type: 'error', error: { type, message } }`, and Gemini `{ error: { code, message, status } }`. Exceptional details can still be supplied via `raw`.

Seed controls latency draws and error probabilities; it does not override SDK retry jitter or callback code. For fully deterministic retries use finite `times`, fixed latency and explicit Retry-After headers. A probability miss produces an empty successful response; use an explicit responder when you need custom success content. Do not assert wall-clock precision on shared CI machines.

### History and assertions

```ts
opneai.assert.calledTimes(2);
opneai.assert.calledWith({ model: 'gpt-4o' });
opneai.assert.promptContains('weather');
opneai.assert.noUnmatchedRequests();
const last = opneai.lastRequest();
```

History includes provider, relative endpoint, model, request body, headers, redacted response, ISO timestamp, duration in milliseconds, status, usage and rule ID. `duration` includes body consumption when completed/cancelled; while a stream is pending it records response-header latency. Network errors have status 0 and `error`. Streaming simulation history stores the assembled response; recording/replay streaming history stores sanitized SSE and extracts available usage events from the fixture. Invalid JSON/unconfigured isolated requests reject before history creation. Assertions inspect redacted history.

## Recording and replay

Recording is the only mode that permits explicitly configured live provider requests. It may incur charges. Credentials are supplied by your application; opneai never discovers them.

```ts
const liveTransport = globalThis.fetch.bind(globalThis); // capture before start
const opneai = createOpneai({
  mode: 'record',
  fixturesDir: './fixtures',
  record: { allowLive: true, transport: liveTransport },
  redact: (value) =>
    JSON.parse(
      JSON.stringify(value).replaceAll('alice@example.com', '[EMAIL]'),
    ),
});
// Use opneai.fetch in the SDK, or opneai.start() with try/finally teardown.
```

```ts
const opneai = createOpneai({ mode: 'replay', fixturesDir: './fixtures' });
const client = new OpenAI({ apiKey: 'mock-key', fetch: opneai.fetch });
// The same SDK call now reads local fixtures. Missing/invalid fixtures throw.
```

Fixtures contain a versioned JSON schema, a canonical request identity and a SHA-256 filename for lookup. Default matching fields are `provider`, `endpoint`, `model`, `body`; order of object keys is irrelevant. Set `matchingFields` to a subset of these in both modes to relax matching intentionally. Authorization headers and URL queries are excluded from identity; known secret fields are redacted before persistence and matching. Requests differing only in redacted secrets share an identity. Configure `redact` identically in record and replay when it changes matching content.

Writes use a private temporary file followed by an atomic, exclusive hard link; duplicate requests fail with `EEXIST` rather than overwrite. Remove or relocate a fixture deliberately to record it again. Your filesystem must support hard links. Fixture keys/schema are validated on read. Do not use fixtures from untrusted sources.

Recording buffers the entire provider response before atomically saving it. It preserves SSE content and approximate transport chunk delays for replay, but is not a live stream proxy. Redaction runs on complete payloads, so secrets spanning transport chunks are handled. Redacted replay chunk boundaries may shift to protect UTF-8. HTTP redirects are disabled for live recording. A custom live transport is trusted to honor Request URL, signal and redirect semantics.

## Vitest, Jest and node:test

For Vitest or Jest, the optional `/testing` entry takes framework hooks without adding a framework runtime dependency:

```ts
import { beforeEach, afterEach, it } from 'vitest'; // or @jest/globals
import { createOpneai } from 'opneai';
import { setupOpneai } from 'opneai/testing';

const opneai = createOpneai();
setupOpneai(opneai, { beforeEach, afterEach });
beforeEach(() => opneai.reply('Hello', 'Hi!')); // register after setupOpneai
it('uses your application', async () => {
  /* call the app, then assert */
});
```

The same helper accepts `beforeEach` and `afterEach` from `node:test`. For concurrent tests, use a fresh isolated `opneai.fetch` per test and `try/finally { opneai.stop(); }`; process-wide global handlers cannot isolate simultaneous tests. Hook ordering matters: setup resets rules before each test.

## CLI

After installation the executable is `opneai`. From this repository use `node dist/cli/index.js` instead.

```sh
npx --package opneai opneai init
npx --package opneai opneai serve --port 4000
npx --package opneai opneai fixtures list
npx --package opneai opneai fixtures validate
npx --package opneai opneai doctor
```

These npx commands apply **after** publication under that name; evaluation is via the local tarball. `init` creates a JSON config, an SDK example, a Node test and `fixtures/` without replacing files. It installs nothing and does not edit your existing package. `--fixtures directory` changes the fixture location. `doctor` checks the runtime and executes an offline transport self-test; it does not contact providers or inspect credentials.

`serve` binds `127.0.0.1` by default, reads `opneai.config.json`, and supports `--config file` and `--port number`. A config like `{ "response": { "content": "Hello!" } }` supplies the fallback. Without a configured response it returns unmatched errors. It serves OpenAI Chat Completions and Responses, including SSE. Limit: 1 MiB request body; request timeout: 30 seconds. Stop with Ctrl+C.

```ts
const client = new OpenAI({
  baseURL: 'http://localhost:4000/v1',
  apiKey: 'mock-key',
});
```

For programmatic server rules, call `createOpneaiServer({ opneai, port?, host?, maxBodyBytes? })`. A default `createOpneai()` instance works: the local server rewrites inbound paths onto the opneai instance's configured provider base URLs and never forwards a request to an upstream provider. It returns `{ server, opneai, url, close }`; `close()` is async. There is no authentication; bind to localhost and use it only as a development/test tool.

## Privacy and security

- No telemetry, install-time scripts, background services or automatic credentials.
- Mock/replay issue no live provider requests. Isolated fetch refuses unrelated URLs.
- Global interception starts only on `start()` and restores handlers on `stop()`.
- Endpoint allowlist, fail-closed unmatched requests, explicit recording consent.
- Authorization/API key/cookie/password/token/secret fields are redacted recursively. Common Bearer and key formats in text are redacted. Recorded Set-Cookie headers are removed.
- Arbitrary secrets embedded in prose cannot be recognized reliably. Supply a custom redactor for PII, proprietary keys and application content; inspect fixtures before committing them. Mock responders and registered predicates are trusted application code.

See [SECURITY.md](SECURITY.md) for reporting and the threat model. opneai makes no model-quality, tokenizer, security certification or full provider conformance claims.

## Development and validation

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm lint
pnpm format:check
pnpm build             # required before CLI tests
pnpm test
pnpm test:node
pnpm test:jest
pnpm coverage
pnpm check:exports     # publint + Are the Types Wrong
pnpm check:pack        # pack, offline install, ESM/CJS/CLI execution
node scripts/benchmark.mjs
```

All provider tests use installed SDKs against local mocks; no real credentials or provider requests. Some tests open loopback servers. CLI tests run real child processes. Coverage enforces 90% lines/statements/functions/branches for core logic; CLI has subprocess tests and is excluded from instrumented coverage. CI targets Node 20/22/24 on Linux and Windows. Local execution does not establish that the remote matrix has passed.

## Known limitations and roadmap

- Node.js 20+ is the supported runtime; browser bundling/Service Workers are not supported.
- Text generation subset only; no real tokenization, reasoning, multimodal payload generation or model execution.
- Global interception is process-scoped and cannot intercept all custom networking stacks.
- No automatic JSON Schema synthesis/validation, function execution, tool dispatch or schema-correct deliberate invalid responses.
- Fixtures store one response per request identity. Recording buffers streams in memory; avoid unbounded provider responses. Live stream passthrough, configurable history caps and fixture migration are future work.
- Local CLI config supplies a single default response; use the programmatic API for advanced rules.
- The native Groq/Ollama/OpenRouter SDKs and latest major SDK versions have not been tested; compatible endpoints use OpenAI SDK tests.
- Vitest, Jest and node:test integrations run with their real test runners. CI provides additional OS/runtime validation when run remotely.

Roadmap: broaden provider conformance fixtures, add bounded recording/history, native provider SDK coverage, richer declarative CLI rule files and browser transport support. See [CONTRIBUTING.md](CONTRIBUTING.md) for how to help and [CHANGELOG.md](CHANGELOG.md) for release scope.

## Contributing and license

Issues, documentation improvements and focused pull requests are welcome. Follow the [contribution guide](CONTRIBUTING.md) and [code of conduct](CODE_OF_CONDUCT.md). MIT licensed; see [LICENSE](LICENSE).
