import { afterEach, expect, it } from 'vitest';
import OpenAI from 'openai';
import Anthropic from '@anthropic-ai/sdk';
import { GoogleGenAI } from '@google/genai';
import {
  createOpneai,
  openaiAdapter,
  anthropicAdapter,
  geminiAdapter,
  groqAdapter,
  ollamaAdapter,
  openrouterAdapter,
  compatibleAdapter,
  type Opneai,
} from '../../src/index.js';
const mocks: Opneai[] = [];
function make(options: Parameters<typeof createOpneai>[0] = {}) {
  const mock = createOpneai(options);
  mocks.push(mock);
  return mock;
}
afterEach(() => {
  mocks.forEach((m) => m.stop());
  mocks.length = 0;
});
const messages = [{ role: 'user' as const, content: 'Hello' }];
it('works with the installed OpenAI SDK and global interception', async () => {
  const mock = make().reply('Hello', 'Paris').start();
  mock.start();
  const result = await new OpenAI({
    apiKey: 'mock-key',
  }).chat.completions.create({ model: 'gpt-4o', messages });
  expect(result.choices[0]?.message.content).toBe('Paris');
  mock.assert.calledTimes(1);
});
it('isolates SDK clients without global interception', async () => {
  const a = make().fallback('a'),
    b = make().fallback('b');
  const results = await Promise.all(
    [a, b].map((mock) =>
      new OpenAI({
        apiKey: 'mock-key',
        fetch: mock.fetch,
      }).chat.completions.create({ model: 'm', messages }),
    ),
  );
  expect(results.map((r) => r.choices[0]?.message.content)).toEqual(['a', 'b']);
});
it('streams OpenAI text and assembles parallel tool calls with SDK helpers', async () => {
  const mock = make().stream({ content: 'Hello 🌍', chunkSize: 1 });
  const client = new OpenAI({ apiKey: 'mock-key', fetch: mock.fetch });
  const stream = client.chat.completions.stream({ model: 'm', messages });
  expect((await stream.finalChatCompletion()).choices[0]?.message.content).toBe(
    'Hello 🌍',
  );
  mock.reset();
  mock.toolCall([
    { name: 'weather', arguments: { city: 'London' } },
    { name: 'time', arguments: {}, id: 'call_clock' },
  ]);
  const tools = await client.chat.completions
    .stream({ model: 'm', messages })
    .finalChatCompletion();
  expect(tools.choices[0]?.message.tool_calls).toHaveLength(2);
  expect(tools.choices[0]?.message.tool_calls?.[1]?.id).toBe('call_clock');
});
it('supports OpenAI Responses text, structured output and event assembly', async () => {
  const mock = make().fallback({ content: 'Responses work!' });
  const client = new OpenAI({ apiKey: 'mock-key', fetch: mock.fetch });
  const response = await client.responses.create({
    model: 'm',
    input: 'Hello',
  });
  expect(response.output_text).toBe('Responses work!');
  const stream = client.responses.stream({ model: 'm', input: 'Hello' });
  expect((await stream.finalResponse()).output_text).toBe('Responses work!');
  mock.reset();
  mock.toolCall({ name: 'lookup', arguments: { id: 2 }, id: 'call_lookup' });
  const tool = await client.responses
    .stream({ model: 'm', input: 'Hello' })
    .finalResponse();
  expect(tool.output[0]).toMatchObject({
    type: 'function_call',
    call_id: 'call_lookup',
    arguments: '{"id":2}',
  });
});
it('tests deterministic SDK retry behavior with Retry-After', async () => {
  const mock = make()
    .error('rate_limit', { times: 2, headers: { 'retry-after-ms': '1' } })
    .fallback('success');
  const client = new OpenAI({
    apiKey: 'mock-key',
    fetch: mock.fetch,
    maxRetries: 2,
  });
  expect(
    (await client.chat.completions.create({ model: 'm', messages })).choices[0]
      ?.message.content,
  ).toBe('success');
  mock.assert.calledTimes(3);
  expect(mock.history().map((r) => r.status)).toEqual([429, 429, 200]);
});
it('returns Anthropic error envelopes the SDK can classify', async () => {
  const mock = make({
    endpoints: anthropicAdapter.baseURLs.map((baseURL) => ({
      baseURL,
      adapter: anthropicAdapter,
    })),
  }).error('rate_limit');
  const client = new Anthropic({
    apiKey: 'mock-key',
    fetch: mock.fetch,
    maxRetries: 0,
  });
  await expect(
    client.messages.create({
      model: 'claude-test',
      max_tokens: 10,
      messages,
    }),
  ).rejects.toMatchObject({
    status: 429,
    error: { type: 'error', error: { type: 'rate_limit_error' } },
  });
});
it('returns Gemini error envelopes with HTTP status codes', async () => {
  make({
    endpoints: geminiAdapter.baseURLs.map((baseURL) => ({
      baseURL,
      adapter: geminiAdapter,
    })),
  })
    .error('authentication')
    .start();
  await expect(
    new GoogleGenAI({ apiKey: 'mock-key' }).models.generateContent({
      model: 'gemini-2.5-flash',
      contents: 'Hello',
    }),
  ).rejects.toMatchObject({ status: 401 });
});
it('supports Anthropic SDK text, tools and accumulated SSE', async () => {
  const mock = make({
    endpoints: anthropicAdapter.baseURLs.map((baseURL) => ({
      baseURL,
      adapter: anthropicAdapter,
    })),
  }).fallback('Claude mock');
  const client = new Anthropic({ apiKey: 'mock-key', fetch: mock.fetch });
  const params = { model: 'claude-test', max_tokens: 50, messages };
  expect((await client.messages.create(params)).content[0]).toMatchObject({
    text: 'Claude mock',
  });
  expect(
    (await client.messages.stream(params).finalMessage()).content[0],
  ).toMatchObject({ text: 'Claude mock' });
  mock.reset();
  mock.toolCall({
    name: 'weather',
    arguments: { city: 'London' },
    id: 'toolu_test',
  });
  expect(
    (await client.messages.stream(params).finalMessage()).content[0],
  ).toMatchObject({
    type: 'tool_use',
    id: 'toolu_test',
    input: { city: 'London' },
  });
});
it('supports Gemini SDK text, streaming and function calls', async () => {
  const mock = make({
    endpoints: geminiAdapter.baseURLs.map((baseURL) => ({
      baseURL,
      adapter: geminiAdapter,
    })),
  })
    .fallback('Gemini mock')
    .start();
  const client = new GoogleGenAI({ apiKey: 'mock-key' });
  const params = { model: 'gemini-2.5-flash', contents: 'Hello' };
  expect((await client.models.generateContent(params)).text).toBe(
    'Gemini mock',
  );
  let text = '';
  for await (const chunk of await client.models.generateContentStream(params))
    text += chunk.text ?? '';
  expect(text).toBe('Gemini mock');
  mock.reset();
  mock.toolCall({ name: 'weather', arguments: { city: 'London' } });
  mock.start();
  expect(
    (await client.models.generateContent(params)).functionCalls?.[0],
  ).toMatchObject({ name: 'weather', args: { city: 'London' } });
});
it.each([
  groqAdapter,
  ollamaAdapter,
  openrouterAdapter,
  compatibleAdapter('custom', ['https://custom.test/v1']),
])('supports $id using OpenAI SDK', async (adapter) => {
  const mock = make({
    endpoints: adapter.baseURLs.map((baseURL) => ({ baseURL, adapter })),
  }).fallback(adapter.id);
  const client = new OpenAI({
    apiKey: 'mock-key',
    baseURL: adapter.baseURLs[0],
    fetch: mock.fetch,
  });
  expect(
    (await client.chat.completions.create({ model: 'test', messages }))
      .choices[0]?.message.content,
  ).toBe(adapter.id);
  expect(mock.lastRequest()?.provider).toBe(adapter.id);
});
it('supports registered custom adapters without modifying the engine', async () => {
  const adapter = {
    ...openaiAdapter,
    id: 'extension',
    render: () => ({ body: { custom: true } }),
  };
  const mock = make({
    endpoints: [{ baseURL: 'http://custom.test/api', adapter }],
  }).fallback('hi');
  expect(
    await (
      await mock.fetch('http://custom.test/api/inference', {
        method: 'POST',
        body: '{}',
      })
    ).json(),
  ).toEqual({ custom: true });
});
