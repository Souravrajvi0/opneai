import OpenAI from 'openai';
import { createMockAI } from 'mockmind-local';
const mock = createMockAI({ seed: 42 });
mock.error('rate_limit', { times: 2, headers: { 'retry-after-ms': '1' } });
mock.fallback('Recovered after two retries');
const client = new OpenAI({
  apiKey: 'mock-key',
  fetch: mock.fetch,
  maxRetries: 2,
});
try {
  console.log(
    (
      await client.chat.completions.create({
        model: 'gpt-4o',
        messages: [{ role: 'user', content: 'Hello' }],
      })
    ).choices[0]?.message.content,
  );
  mock.assert.calledTimes(3);
  console.log(mock.history().map((r) => r.status));
} finally {
  mock.stop();
}
