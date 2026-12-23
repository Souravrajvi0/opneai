import OpenAI from 'openai';
import { createOpneai } from '@souravrajvi/opneai';
const opneai = createOpneai().reply('What is the capital of France?', 'Paris');
const client = new OpenAI({ apiKey: 'mock-key', fetch: opneai.fetch });
try {
  const result = await client.chat.completions.create({
    model: 'gpt-4o',
    messages: [{ role: 'user', content: 'What is the capital of France?' }],
  });
  console.log(result.choices[0]?.message.content);
  opneai.assert.calledTimes(1);
} finally {
  opneai.stop();
}
