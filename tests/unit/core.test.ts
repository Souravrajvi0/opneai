import { describe, expect, it, vi, afterEach } from 'vitest';
import {
  createOpneai,
  type Opneai,
  type AIRequest,
  type Matcher,
} from '../../src/index.js';
import { matches, subset } from '../../src/core/matcher.js';
import { Registry } from '../../src/core/registry.js';
import { wait } from '../../src/simulation/latency.js';
import { chunks } from '../../src/streaming/sse.js';
import { eventStream } from '../../src/streaming/generator.js';
import { seededRandom } from '../../src/simulation/random.js';
import { redact, redactWire } from '../../src/recording/redaction.js';
import { errorBody } from '../../src/simulation/errors.js';
const url = 'https://api.openai.com/v1/chat/completions';
const body = (prompt = 'Hello', extra = {}) => ({
  model: 'test-model',
  messages: [{ role: 'user', content: prompt }],
  ...extra,
});
const send = (mock: Opneai, prompt = 'Hello', extra = {}) =>
  mock.fetch(url, {
    method: 'POST',
    body: JSON.stringify(body(prompt, extra)),
  });
const text = async (response: Response) =>
  (await response.json()).choices[0].message.content as string;
const mocks: Opneai[] = [];
function make() {
  const m = createOpneai();
  mocks.push(m);
  return m;
}
afterEach(() => {
  mocks.forEach((m) => m.stop());
  mocks.length = 0;
  vi.useRealTimers();
});
describe('matching and rules', () => {
  it.each<Matcher>([
    'Hello',
    /hello/gi,
    { model: /test/, messages: [{ role: 'user', content: 'Hello' }] },
    { body: { messages: [{ role: 'user' }] } },
    (r) => r.prompt === 'Hello',
    { predicate: (r) => r.model === 'test-model' },
    { provider: 'openai', endpoint: '/chat/completions' },
  ])('matches supported matcher %s', async (match) => {
    const mock = make().reply(match, 'yes');
    expect(await text(await send(mock))).toBe('yes');
    expect(await text(await send(mock))).toBe('yes');
  });
  it('compares deep partial objects and exact array lengths safely', () => {
    expect(subset(null, {})).toBe(false);
    expect(subset({}, null)).toBe(false);
    expect(subset({ a: { b: 1, c: 2 } }, { a: { b: 1 } })).toBe(true);
    expect(subset([1, 2], [1])).toBe(false);
    expect(subset({ a: 1 }, { b: undefined })).toBe(false);
    expect(subset('a', 'b')).toBe(false);
  });
  it('uses priority then registration order, with a last-resort fallback', async () => {
    const mock = make()
      .fallback('fallback')
      .reply(/hello/i, 'first')
      .reply('Hello', 'second');
    mock.add({
      match: 'Hello',
      priority: 2,
      times: 1,
      id: 'special',
      response: 'priority',
    });
    expect(await text(await send(mock))).toBe('priority');
    expect(mock.lastRequest()?.rule).toBe('special');
    expect(await text(await send(mock))).toBe('first');
    expect(await text(await send(mock, 'other'))).toBe('fallback');
  });
  it('rejects invalid rules and supports all negative matcher branches', () => {
    const registry = new Registry();
    expect(() => registry.add({ response: '', times: 0 })).toThrow();
    expect(() => registry.add({ response: '', priority: NaN })).toThrow();
    const request: AIRequest = {
      prompt: 'yes',
      model: 'm',
      provider: 'p',
      endpoint: '/x',
      messages: [],
      body: {},
      url: 'https://example.test/x',
      headers: {},
    };
    for (const match of [
      'no',
      /no/,
      { model: 'n' },
      { provider: 'q' },
      { endpoint: '/y' },
      { messages: [{}] },
      { body: { a: 1 } },
      { predicate: () => false },
    ])
      expect(matches(request, match)).toBe(false);
  });
  it('runs sync and async callbacks and records callback failures', async () => {
    const mock = make()
      .reply('sync', (r) => ({ content: r.model }))
      .reply('async', async (r) => ({ json: { prompt: r.prompt } }))
      .reply('fail', () => {
        throw new Error('callback failed');
      });
    expect(await text(await send(mock, 'sync'))).toBe('test-model');
    expect(JSON.parse(await text(await send(mock, 'async')))).toEqual({
      prompt: 'async',
    });
    await expect(send(mock, 'fail')).rejects.toThrow('callback failed');
    expect(mock.lastRequest()?.error).toBe('callback failed');
  });
  it('reserves sequences before asynchronous callbacks complete', async () => {
    const mock = make().sequence([
      async () => {
        await wait(15);
        return 'first';
      },
      'second',
      { content: 'third' },
    ]);
    const results = await Promise.all([send(mock), send(mock), send(mock)]);
    expect(await Promise.all(results.map(text))).toEqual([
      'first',
      'second',
      'third',
    ]);
    await expect(send(mock)).rejects.toThrow('exhausted');
    expect(() => make().sequence([])).toThrow('empty');
  });
  it.each(['cycle', 'repeat-last'] as const)(
    'supports sequence exhaustion %s',
    async (exhausted) => {
      const mock = make().sequence(['a', 'b'], { exhausted });
      expect(await text(await send(mock))).toBe('a');
      expect(await text(await send(mock))).toBe('b');
      expect(await text(await send(mock))).toBe(
        exhausted === 'cycle' ? 'a' : 'b',
      );
    },
  );
  it('scopes OpenAI chat and Responses rules', async () => {
    const mock = make();
    mock.openai.chat.completions.create({ match: /Hello/, response: 'chat' });
    mock.openai.responses.create({ response: { content: 'responses' } });
    expect(await text(await send(mock))).toBe('chat');
    const r = await mock.fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      body: JSON.stringify({ model: 'm', input: 'Hello' }),
    });
    expect((await r.json()).output[0].content[0].text).toBe('responses');
  });
});
describe('history, assertions, isolation, safety', () => {
  it('tracks redacted immutable history and assertions', async () => {
    const mock = make().reply('weather', {
      content: 'sunny',
      usage: { inputTokens: 4, outputTokens: 2 },
    });
    const r = await mock.fetch(url, {
      method: 'POST',
      headers: { authorization: 'Bearer secret-key', 'x-api-key': 'private' },
      body: JSON.stringify(body('weather', { api_key: 'private' })),
    });
    await r.text();
    mock.assert.calledTimes(1);
    mock.assert.calledWith({ model: 'test-model' });
    mock.assert.promptContains('weather');
    mock.assert.noUnmatchedRequests();
    expect(mock.lastRequest()).toMatchObject({
      provider: 'openai',
      status: 200,
      unmatched: false,
      headers: { authorization: '[REDACTED]' },
      body: { api_key: '[REDACTED]' },
      usage: { total_tokens: 6 },
    });
    expect(mock.lastRequest()!.duration).toBeGreaterThanOrEqual(0);
    const h = mock.history();
    h[0]!.body.model = 'changed';
    expect(mock.lastRequest()!.model).toBe('test-model');
    expect(() => mock.assert.calledTimes(2)).toThrow('expected 2');
    expect(() => mock.assert.calledWith({ model: 'unknown' })).toThrow();
    expect(() => mock.assert.promptContains('snow')).toThrow();
    mock.clearHistory();
    expect(mock.lastRequest()).toBeUndefined();
  });
  it('blocks unmatched inference and non-POST calls without leaking body', async () => {
    const mock = make();
    expect((await send(mock)).status).toBe(501);
    expect(() => mock.assert.noUnmatchedRequests()).toThrow();
    expect((await mock.fetch(url)).status).toBe(405);
    expect(mock.lastRequest()?.response).toHaveProperty('error');
  });
  it('refuses unrelated isolated fetches and URL prefix tricks', async () => {
    const mock = make().fallback('safe');
    for (const candidate of [
      'https://example.com',
      'https://api.openai.com.evil.test/v1/chat/completions',
      'https://api.openai.com/v11/chat/completions',
    ])
      await expect(mock.fetch(candidate)).rejects.toThrow('unconfigured');
  });
  it('validates modes, endpoints, and explicit recording consent', () => {
    expect(() => createOpneai({ mode: 'bad' as 'mock' })).toThrow('mode');
    expect(() => createOpneai({ mode: 'record' })).toThrow('allowLive');
    expect(() => createOpneai({ mode: 'replay' })).toThrow('fixturesDir');
    for (const baseURL of [
      'file:///tmp',
      'https://user:pass@api.example/v1',
      'https://api.example/v1?key=a',
      'https://api.example/v1#hash',
    ])
      expect(() =>
        createOpneai({
          endpoints: [
            {
              baseURL,
              adapter: {
                id: '',
                baseURLs: [],
                parse: () => ({}) as AIRequest,
                render: () => ({ body: {} }),
              },
            },
          ],
        }),
      ).toThrow('Endpoints');
  });
  it('blocks malformed and non-object bodies', async () => {
    for (const bad of ['bad', 'null', '[]', '"text"'])
      await expect(
        make().fetch(url, { method: 'POST', body: bad }),
      ).rejects.toThrow('JSON');
  });
  it('supports custom redaction', async () => {
    const mock = createOpneai({
      redact: (value) =>
        JSON.parse(
          JSON.stringify(value).replaceAll('alice@example.com', '[EMAIL]'),
        ),
    });
    mocks.push(mock);
    mock.fallback('alice@example.com');
    await (await send(mock, 'alice@example.com')).text();
    expect(JSON.stringify(mock.history())).not.toContain('alice@example.com');
  });
  it('reset clears rules, history, latency and seeded state', async () => {
    const mock = make().fallback('yes').latency(1);
    await (await send(mock)).text();
    mock.reset();
    expect(mock.callCount()).toBe(0);
    expect((await send(mock)).status).toBe(501);
  });
});
describe('simulation and streams', () => {
  it.each([
    ['rate_limit', 429],
    ['authentication', 401],
    ['forbidden', 403],
    ['not_found', 404],
    ['server_error', 500],
    ['unavailable', 503],
    ['context_length_exceeded', 400],
  ] as const)('simulates %s', async (kind, status) => {
    const mock = make().error(kind);
    const r = await send(mock);
    expect(r.status).toBe(status);
    expect(await r.json()).toHaveProperty('error.code', kind);
    if (status === 429) expect(r.headers.get('retry-after')).toBe('0');
  });
  it('builds provider-specific HTTP error bodies', () => {
    expect(errorBody('rate_limit')).toMatchObject({
      error: { code: 'rate_limit', message: 'Simulated rate_limit' },
    });
    expect(errorBody('rate_limit', {}, 'anthropic')).toEqual({
      type: 'error',
      error: { type: 'rate_limit_error', message: 'Simulated rate_limit' },
    });
    expect(errorBody('authentication', {}, 'gemini')).toEqual({
      error: {
        code: 401,
        message: 'Simulated authentication',
        status: 'UNAUTHENTICATED',
      },
    });
    expect(errorBody('forbidden', {}, 'anthropic').error).toMatchObject({
      type: 'permission_error',
    });
    expect(errorBody('not_found', {}, 'anthropic').error).toMatchObject({
      type: 'not_found_error',
    });
    expect(errorBody('unavailable', {}, 'anthropic').error).toMatchObject({
      type: 'overloaded_error',
    });
    expect(errorBody('server_error', {}, 'anthropic').error).toMatchObject({
      type: 'api_error',
    });
    expect(
      errorBody('context_length_exceeded', {}, 'anthropic').error,
    ).toMatchObject({ type: 'invalid_request_error' });
    expect(errorBody('forbidden', {}, 'gemini').error).toMatchObject({
      status: 'PERMISSION_DENIED',
    });
    expect(errorBody('not_found', {}, 'gemini').error).toMatchObject({
      status: 'NOT_FOUND',
    });
    expect(errorBody('unavailable', {}, 'gemini').error).toMatchObject({
      status: 'UNAVAILABLE',
    });
    expect(errorBody('server_error', {}, 'gemini').error).toMatchObject({
      status: 'INTERNAL',
    });
    expect(
      errorBody('context_length_exceeded', {}, 'gemini').error,
    ).toMatchObject({ status: 'INVALID_ARGUMENT' });
  });
  it.each([400, 401, 403, 404, 429, 500, 503])(
    'supports arbitrary HTTP error status %i and headers',
    async (status) => {
      const r = await send(
        make().error('server_error', {
          status,
          message: 'custom',
          headers: { 'retry-after': '1' },
        }),
      );
      expect(r.status).toBe(status);
      expect(r.headers.get('retry-after')).toBe('1');
      expect((await r.json()).error.message).toBe('custom');
    },
  );
  it.each(['network', 'connection_reset', 'timeout'] as const)(
    'simulates %s failures',
    async (kind) => {
      const mock = make().error(kind, { timeoutMs: 1 });
      await expect(send(mock)).rejects.toThrow(/Simulated/);
      expect(mock.lastRequest()?.status).toBe(0);
    },
  );
  it('validates probabilities and supports seeded probabilistic success', async () => {
    for (const probability of [-1, 2, NaN])
      expect(() => make().error('rate_limit', { probability })).toThrow(
        'probability',
      );
    const mock = make().error('server_error', { probability: 0 });
    expect(await text(await send(mock))).toBe('');
    const randomA = seededRandom(42),
      randomB = seededRandom(42);
    expect(Array.from({ length: 20 }, randomA)).toEqual(
      Array.from({ length: 20 }, randomB),
    );
  });
  it('validates latency, observes cancellation, supports random ranges', async () => {
    for (const latency of [
      -1,
      NaN,
      { min: 2, max: 1 },
      { min: 0, max: Infinity },
    ])
      expect(() => make().latency(latency)).toThrow('latency');
    const mock = make().fallback('yes').latency({ min: 1, max: 3 });
    expect(await text(await send(mock))).toBe('yes');
    mock.latency(1000);
    const controller = new AbortController();
    const promise = mock.fetch(url, {
      method: 'POST',
      body: JSON.stringify(body()),
      signal: controller.signal,
    });
    setTimeout(() => controller.abort(new Error('cancelled')), 5);
    await expect(promise).rejects.toThrow('cancelled');
    await expect(
      mock.fetch(url, { signal: AbortSignal.abort(new Error('already')) }),
    ).rejects.toThrow('already');
  });
  it('stop aborts pending delayed requests', async () => {
    const mock = make().fallback('yes').latency(1000);
    const promise = send(mock);
    setTimeout(() => mock.stop(), 5);
    await expect(promise).rejects.toThrow('stopped');
  });
  it('streams code points with TTFT, delay, and completion events', async () => {
    const mock = make().stream({
      content: 'Hi 🌍!',
      chunkSize: 1,
      delay: 1,
      timeToFirstToken: 3,
    });
    const r = await send(mock, 'Hello', {
      stream: true,
      stream_options: { include_usage: true },
    });
    expect(r.headers.get('content-type')).toContain('event-stream');
    const all = await r.text();
    expect(all).toContain('🌍');
    expect(all).toContain('[DONE]');
    expect(all).toContain('chat.completion.chunk');
    expect(all).toContain('"usage"');
    expect(chunks('🌍a', 1)).toEqual(['🌍', 'a']);
    expect(() => chunks('', 0)).toThrow('chunkSize');
  });
  it('supports cancellation, interruption, and abort before stream read', async () => {
    const mock = make().stream({ content: 'long text', delay: 1000 });
    const r = await send(mock, 'Hello', { stream: true });
    const reader = r.body!.getReader();
    await reader.read();
    await reader.cancel();
    const interrupted = await send(
      make().stream({ content: 'text', interruptAfter: 1 }),
      'Hello',
      { stream: true },
    );
    await expect(interrupted.text()).rejects.toThrow('interruption');
    const abort = new AbortController();
    const raw = eventStream(
      ['x'],
      { timeToFirstToken: 1000 },
      abort.signal,
    ).getReader();
    const read = raw.read();
    abort.abort(new Error('aborted'));
    await expect(read).rejects.toThrow('aborted');
    const pre = eventStream(['x'], {}, AbortSignal.abort(new Error('pre')));
    await expect(new Response(pre).text()).rejects.toThrow('pre');
    const done = eventStream([]);
    expect(await new Response(done).text()).toBe('');
  });
  it('wait cleans listeners for resolution and abortion and validates delays', async () => {
    await expect(wait(-1)).rejects.toThrow('Delay');
    await expect(wait(1, AbortSignal.abort('aborted'))).rejects.toBe('aborted');
    const c = new AbortController();
    await wait(0, c.signal);
    c.abort();
  });
  it('supports raw responses, JSON and malformed JSON without executing tools', async () => {
    const mock = make()
      .reply('json', { json: { count: 'wrong-type' } })
      .reply('invalid', { content: '{bad' })
      .reply('raw', {
        raw: { custom: true },
        status: 202,
        headers: { 'x-test': 'yes' },
      });
    expect(await text(await send(mock, 'json'))).toBe('{"count":"wrong-type"}');
    expect(await text(await send(mock, 'invalid'))).toBe('{bad');
    const raw = await send(mock, 'raw');
    expect(raw.status).toBe(202);
    expect(raw.headers.get('x-test')).toBe('yes');
    expect(await raw.json()).toEqual({ custom: true });
    const tool = make().toolCall([
      { name: 'get_weather', arguments: '{invalid', id: 'call_explicit' },
      { name: 'other', arguments: {} },
    ]);
    const result = await (await send(tool)).json();
    expect(result.choices[0].message.tool_calls).toHaveLength(2);
    expect(result.choices[0].message.tool_calls[0].function.arguments).toBe(
      '{invalid',
    );
  });
  it('handles no-content status and unsupported raw streaming', async () => {
    const mock = make().fallback({ raw: {}, status: 204 });
    const r = await send(mock);
    expect(r.status).toBe(204);
    expect(await r.text()).toBe('');
    await expect(
      send(make().fallback({ raw: {} }), 'Hello', { stream: true }),
    ).rejects.toThrow('streaming');
  });
  it('redacts common secret forms and structured SSE', () => {
    expect(
      redact({
        password: 'secret',
        array: ['Bearer abc', 'sk-1234567890'],
        nested: { apiKey: 'x' },
      }),
    ).toEqual({
      password: '[REDACTED]',
      array: ['Bearer [REDACTED]', '[REDACTED]'],
      nested: { apiKey: '[REDACTED]' },
    });
    expect(
      redactWire('data: {"apiKey":"secret"}\n\ndata: [DONE]\n\n', redact),
    ).not.toContain('secret');
  });
});
