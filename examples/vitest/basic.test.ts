import { afterEach, beforeEach, expect, it } from 'vitest';
import OpenAI from 'openai';
import { createOpneai } from '@souravrajvi/opneai';
import { setupOpneai } from '@souravrajvi/opneai/testing';
const opneai = createOpneai();
setupOpneai(opneai, { beforeEach, afterEach });
beforeEach(() => {
  opneai.reply('Hello', 'Hi!');
});
it('mocks the SDK with automatic teardown', async () => {
  const client = new OpenAI({ apiKey: 'mock-key' });
  const response = await client.chat.completions.create({
    model: 'gpt-4o',
    messages: [{ role: 'user', content: 'Hello' }],
  });
  expect(response.choices[0]?.message.content).toBe('Hi!');
  opneai.assert.calledTimes(1);
});
