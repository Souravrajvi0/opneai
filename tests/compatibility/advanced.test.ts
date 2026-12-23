import { expect, it } from 'vitest';
import OpenAI from 'openai';
import { createOpneai } from '../../src/index.js';
it('supports multi-step tool results and JSON-schema request matching', async () => {
  const mock = createOpneai();
  mock.toolCall(
    { name: 'weather', arguments: { city: 'London' }, id: 'call_weather' },
    { predicate: (r) => !r.messages.some((m: any) => m.role === 'tool') },
  );
  mock.reply(
    {
      body: { response_format: { type: 'json_schema' } },
      predicate: (r) =>
        r.messages.some(
          (m: any) => m.role === 'tool' && m.tool_call_id === 'call_weather',
        ),
    },
    { json: { conditions: 'sunny' } },
  );
  const client = new OpenAI({ apiKey: 'mock-key', fetch: mock.fetch });
  const messages: OpenAI.ChatCompletionMessageParam[] = [
    { role: 'user', content: 'London weather?' },
  ];
  try {
    const first = await client.chat.completions.create({
      model: 'm',
      messages,
    });
    messages.push(first.choices[0]!.message, {
      role: 'tool',
      tool_call_id: 'call_weather',
      content: '{"conditions":"sunny"}',
    });
    const second = await client.chat.completions.create({
      model: 'm',
      messages,
      response_format: {
        type: 'json_schema',
        json_schema: {
          name: 'weather',
          strict: true,
          schema: {
            type: 'object',
            properties: { conditions: { type: 'string' } },
            required: ['conditions'],
            additionalProperties: false,
          },
        },
      },
    });
    expect(JSON.parse(second.choices[0]!.message.content!)).toEqual({
      conditions: 'sunny',
    });
    mock.assert.calledTimes(2);
    mock.assert.noUnmatchedRequests();
  } finally {
    mock.stop();
  }
});
it('lets the SDK enforce its own request timeout via AbortSignal', async () => {
  const mock = createOpneai().fallback('slow').latency(1000);
  const client = new OpenAI({
    apiKey: 'mock-key',
    fetch: mock.fetch,
    timeout: 10,
    maxRetries: 0,
  });
  try {
    await expect(
      client.chat.completions.create({
        model: 'm',
        messages: [{ role: 'user', content: 'Hi' }],
      }),
    ).rejects.toBeInstanceOf(OpenAI.APIConnectionTimeoutError);
  } finally {
    mock.stop();
  }
});
it('allows SDK cancellation while consuming a stream', async () => {
  const mock = createOpneai().stream({
    content: 'a very long stream',
    chunkSize: 1,
    delay: 1000,
  });
  const client = new OpenAI({ apiKey: 'mock-key', fetch: mock.fetch });
  try {
    const stream = await client.chat.completions.create({
      model: 'm',
      messages: [{ role: 'user', content: 'Hi' }],
      stream: true,
    });
    for await (const chunk of stream) {
      expect(chunk.choices).toHaveLength(1);
      stream.controller.abort();
      break;
    }
    expect(stream.controller.signal.aborted).toBe(true);
    mock.assert.calledTimes(1);
  } finally {
    mock.stop();
  }
});
