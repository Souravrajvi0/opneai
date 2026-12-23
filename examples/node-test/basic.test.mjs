import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createMockAI } from 'mockmind-local';
import { setupMockAI } from 'mockmind-local/testing';
const mock = createMockAI();
setupMockAI(mock, { beforeEach, afterEach });
beforeEach(() => {
  mock.fallback('Node test works');
});
test('uses generic lifecycle hooks', async () => {
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    body: '{}',
  });
  assert.equal(
    (await response.json()).choices[0].message.content,
    'Node test works',
  );
  mock.assert.calledTimes(1);
});
