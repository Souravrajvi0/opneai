import OpenAI from 'openai';
import { createMockAI } from 'mockmind-local';
const mock = createMockAI().reply('What is the capital of France?', 'Paris');
const client = new OpenAI({ apiKey: 'mock-key', fetch: mock.fetch });
try {
  const result = await client.chat.completions.create({
    model: 'gpt-4o',
    messages: [{ role: 'user', content: 'What is the capital of France?' }],
  });
  console.log(result.choices[0]?.message.content);
  mock.assert.calledTimes(1);
} finally {
  mock.stop();
}
