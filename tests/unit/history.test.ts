import { expect, it } from 'vitest';
import { responseSummary } from '../../src/core/history.js';
it('reads native usage from JSON and SSE payloads while preserving response content', () => {
  expect(responseSummary('{"usage":{"total_tokens":5}}')).toEqual({
    response: { usage: { total_tokens: 5 } },
    usage: { total_tokens: 5 },
  });
  expect(
    responseSummary('{"usageMetadata":{"totalTokenCount":4}}').usage,
  ).toEqual({ totalTokenCount: 4 });
  expect(responseSummary('null').response).toBeNull();
  expect(responseSummary('plain text')).toEqual({
    response: 'plain text',
    usage: undefined,
  });
  const text =
    'event: message_start\ndata: {"message":{"usage":{"input_tokens":2,"output_tokens":0}}}\n\ndata: {"usage":{"output_tokens":3}}\n\ndata: [DONE]\n\n';
  expect(responseSummary(text)).toEqual({
    response: text,
    usage: { input_tokens: 2, output_tokens: 3 },
  });
  expect(
    responseSummary('data: {"response":{"usage":{"total_tokens":5}}}\n').usage,
  ).toEqual({ total_tokens: 5 });
  expect(
    responseSummary('data: {"usageMetadata":{"totalTokenCount":4}}\n').usage,
  ).toEqual({ totalTokenCount: 4 });
  expect(
    responseSummary('data: {"type":"response.created"}\n').usage,
  ).toBeUndefined();
});
