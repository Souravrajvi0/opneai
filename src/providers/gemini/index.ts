import type { Body, ProviderAdapter } from '../../types/index.js';
import { requestData } from '../common.js';
import { chunks, sse } from '../../streaming/sse.js';
export const geminiAdapter: ProviderAdapter = {
  id: 'gemini',
  baseURLs: ['https://generativelanguage.googleapis.com/v1beta'],
  parse: (r, b, base) => requestData('gemini', r, b, base),
  render(request, response) {
    if (response.raw !== undefined) return { body: response.raw as Body };
    const text =
      response.json !== undefined
        ? JSON.stringify(response.json)
        : (response.content ?? '');
    const parts: Body[] = response.toolCalls?.length
      ? response.toolCalls.map((t) => ({
          functionCall: {
            name: t.name,
            args: t.arguments,
            ...(t.id ? { id: t.id } : {}),
          },
        }))
      : [{ text }];
    const usageMetadata = {
      promptTokenCount: response.usage?.inputTokens ?? 0,
      candidatesTokenCount: response.usage?.outputTokens ?? 0,
      totalTokenCount:
        (response.usage?.inputTokens ?? 0) +
        (response.usage?.outputTokens ?? 0),
    };
    const result = (p: Body[], done = false) => ({
      candidates: [
        {
          content: { role: 'model', parts: p },
          index: 0,
          ...(done ? { finishReason: 'STOP' } : {}),
        },
      ],
      modelVersion: request.model,
      ...(done ? { usageMetadata } : {}),
    });
    return {
      body: result(parts, true),
      events: [
        ...(response.toolCalls?.length
          ? [sse(result(parts))]
          : chunks(text, response.stream?.chunkSize).map((t) =>
              sse(result([{ text: t }])),
            )),
        sse(result([], true)),
      ],
    };
  },
};
