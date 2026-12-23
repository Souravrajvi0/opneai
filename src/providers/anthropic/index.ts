import type { Body, ProviderAdapter } from '../../types/index.js';
import { requestData } from '../common.js';
import { chunks, sse } from '../../streaming/sse.js';
export const anthropicAdapter: ProviderAdapter = {
  id: 'anthropic',
  baseURLs: ['https://api.anthropic.com/v1'],
  parse: (r, b, base) => requestData('anthropic', r, b, base),
  render(request, response, id) {
    if (response.raw !== undefined) return { body: response.raw as Body };
    const text =
      response.json !== undefined
        ? JSON.stringify(response.json)
        : (response.content ?? '');
    const content: Body[] = response.toolCalls?.length
      ? response.toolCalls.map((t, i) => ({
          type: 'tool_use',
          id: t.id ?? `toolu_${i}`,
          name: t.name,
          input: t.arguments,
        }))
      : [{ type: 'text', text }];
    const usage = {
      input_tokens: response.usage?.inputTokens ?? 0,
      output_tokens: response.usage?.outputTokens ?? 0,
    };
    const body = {
      id,
      type: 'message',
      role: 'assistant',
      content,
      model: request.model,
      stop_reason: response.toolCalls?.length ? 'tool_use' : 'end_turn',
      stop_sequence: null,
      usage,
    };
    const event = (type: string, rest: Body) => sse({ type, ...rest }, type);
    const events = [
      event('message_start', {
        message: {
          ...body,
          content: [],
          stop_reason: null,
          usage: { ...usage, output_tokens: 0 },
        },
      }),
    ];
    content.forEach((block, index) => {
      const tool = block.type === 'tool_use';
      events.push(
        event('content_block_start', {
          index,
          content_block: tool
            ? { ...block, input: {} }
            : { type: 'text', text: '' },
        }),
      );
      for (const part of chunks(
        tool ? JSON.stringify(block.input) : block.text,
        response.stream?.chunkSize,
      ))
        events.push(
          event('content_block_delta', {
            index,
            delta: tool
              ? { type: 'input_json_delta', partial_json: part }
              : { type: 'text_delta', text: part },
          }),
        );
      events.push(event('content_block_stop', { index }));
    });
    events.push(
      event('message_delta', {
        delta: { stop_reason: body.stop_reason, stop_sequence: null },
        usage: { output_tokens: usage.output_tokens },
      }),
      event('message_stop', {}),
    );
    return { body, events };
  },
};
