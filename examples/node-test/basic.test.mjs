import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createOpneai } from '@souravrajvi/opneai';
import { setupOpneai } from '@souravrajvi/opneai/testing';
const opneai = createOpneai();
setupOpneai(opneai, { beforeEach, afterEach });
beforeEach(() => {
  opneai.fallback('Node test works');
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
  opneai.assert.calledTimes(1);
});
