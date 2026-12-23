import OpenAI from 'openai';
import { createOpneai } from '@souravrajvi/opneai';
const opneai = createOpneai({ seed: 42 });
opneai.error('rate_limit', { times: 2, headers: { 'retry-after-ms': '1' } });
opneai.fallback('Recovered after two retries');
const client = new OpenAI({
  apiKey: 'mock-key',
  fetch: opneai.fetch,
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
  opneai.assert.calledTimes(3);
  console.log(opneai.history().map((r) => r.status));
} finally {
  opneai.stop();
}
