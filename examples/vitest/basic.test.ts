import { afterEach, beforeEach, expect, it } from 'vitest';
import OpenAI from 'openai';
import { createMockAI } from 'mockmind-local';
import { setupMockAI } from 'mockmind-local/testing';
const mock = createMockAI();
setupMockAI(mock, { beforeEach, afterEach });
beforeEach(() => {
  mock.reply('Hello', 'Hi!');
});
it('mocks the SDK with automatic teardown', async () => {
  const client = new OpenAI({ apiKey: 'mock-key' });
  const response = await client.chat.completions.create({
    model: 'gpt-4o',
    messages: [{ role: 'user', content: 'Hello' }],
  });
  expect(response.choices[0]?.message.content).toBe('Hi!');
  mock.assert.calledTimes(1);
});
