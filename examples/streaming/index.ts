import OpenAI from 'openai';
import { createMockAI } from 'mockmind-local';
const mock = createMockAI().stream({
  content: 'Hello 🌍!',
  chunkSize: 1,
  delay: 20,
  timeToFirstToken: 50,
});
const client = new OpenAI({ apiKey: 'mock-key', fetch: mock.fetch });
try {
  const stream = await client.chat.completions.create({
    model: 'gpt-4o',
    messages: [{ role: 'user', content: 'Hello' }],
    stream: true,
  });
  for await (const chunk of stream)
    process.stdout.write(chunk.choices[0]?.delta.content ?? '');
  process.stdout.write('\n');
} finally {
  mock.stop();
}
