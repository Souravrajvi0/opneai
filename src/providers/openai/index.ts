import type {
  AIRequest,
  Body,
  MockResponse,
  ProviderAdapter,
  WireResponse,
} from '../../types/index.js';
import { requestData } from '../common.js';
import { chunks, sse } from '../../streaming/sse.js';
function contentOf(response: MockResponse): string {
  return response.json !== undefined
    ? JSON.stringify(response.json)
    : (response.content ?? '');
}
function render(
  request: AIRequest,
  response: MockResponse,
  id: string,
): WireResponse {
  if (response.raw !== undefined) return { body: response.raw as Body };
  const text = contentOf(response);
  const tools = response.toolCalls ?? [];
  const input = response.usage?.inputTokens ?? 0;
  const output = response.usage?.outputTokens ?? 0;
  if (request.endpoint === '/responses') {
    const items: Body[] = tools.length
      ? tools.map((t, i) => ({
          type: 'function_call',
          id: `${id}_${i}`,
          call_id: t.id ?? `call_${i}`,
          name: t.name,
          arguments:
            typeof t.arguments === 'string'
              ? t.arguments
              : JSON.stringify(t.arguments),
          status: 'completed',
        }))
      : [
          {
            type: 'message',
            id: `${id}_msg`,
            role: 'assistant',
            status: 'completed',
            content: [
              { type: 'output_text', text, annotations: [], logprobs: [] },
            ],
          },
        ];
    const body = {
      id,
      object: 'response',
      created_at: 0,
      model: request.model,
      status: 'completed',
      error: null,
      incomplete_details: null,
      output: items,
      parallel_tool_calls: true,
      tool_choice: 'auto',
      tools: [],
      usage: {
        input_tokens: input,
        output_tokens: output,
        total_tokens: input + output,
        input_tokens_details: { cached_tokens: 0 },
        output_tokens_details: { reasoning_tokens: 0 },
      },
    };
    let sequence = 0;
    const event = (type: string, data: Body) =>
      sse({ type, ...data, sequence_number: sequence++ }, type);
    const events = [
      event('response.created', {
        response: { ...body, status: 'in_progress', output: [], usage: null },
      }),
      event('response.in_progress', {
        response: { ...body, status: 'in_progress', output: [], usage: null },
      }),
    ];
    items.forEach((item, index) => {
      events.push(
        event('response.output_item.added', {
          output_index: index,
          item: {
            ...item,
            status: 'in_progress',
            ...(item.type === 'message' ? { content: [] } : { arguments: '' }),
          },
        }),
      );
      if (item.type === 'function_call') {
        for (const delta of chunks(item.arguments!, response.stream?.chunkSize))
          events.push(
            event('response.function_call_arguments.delta', {
              item_id: item.id,
              output_index: index,
              delta,
            }),
          );
        events.push(
          event('response.function_call_arguments.done', {
            item_id: item.id,
            output_index: index,
            arguments: item.arguments,
          }),
        );
      } else {
        events.push(
          event('response.content_part.added', {
            item_id: item.id,
            output_index: index,
            content_index: 0,
            part: {
              type: 'output_text',
              text: '',
              annotations: [],
              logprobs: [],
            },
          }),
        );
        for (const delta of chunks(text, response.stream?.chunkSize))
          events.push(
            event('response.output_text.delta', {
              item_id: item.id,
              output_index: index,
              content_index: 0,
              delta,
              logprobs: [],
            }),
          );
        events.push(
          event('response.output_text.done', {
            item_id: item.id,
            output_index: index,
            content_index: 0,
            text,
            logprobs: [],
          }),
          event('response.content_part.done', {
            item_id: item.id,
            output_index: index,
            content_index: 0,
            part: item.content![0],
          }),
        );
      }
      events.push(
        event('response.output_item.done', { output_index: index, item }),
      );
    });
    events.push(event('response.completed', { response: body }));
    return { body, events };
  }
  const toolCalls = tools.map((t, i) => ({
    id: t.id ?? `call_${i}`,
    type: 'function',
    function: {
      name: t.name,
      arguments:
        typeof t.arguments === 'string'
          ? t.arguments
          : JSON.stringify(t.arguments),
    },
  }));
  const usage = {
    prompt_tokens: input,
    completion_tokens: output,
    total_tokens: input + output,
  };
  const base = {
    id,
    object: 'chat.completion',
    created: 0,
    model: request.model,
  };
  const finish = tools.length ? 'tool_calls' : 'stop';
  const body = {
    ...base,
    choices: [
      {
        index: 0,
        message: {
          role: 'assistant',
          content: tools.length ? null : text,
          refusal: null,
          ...(tools.length ? { tool_calls: toolCalls } : {}),
        },
        logprobs: null,
        finish_reason: finish,
      },
    ],
    usage,
  };
  const chunk = (delta: Body, finish_reason: string | null = null) =>
    sse({
      ...base,
      object: 'chat.completion.chunk',
      choices: [{ index: 0, delta, logprobs: null, finish_reason }],
    });
  const events = [chunk({ role: 'assistant', content: '' })];
  if (tools.length)
    toolCalls.forEach((t, index) => {
      events.push(
        chunk({
          tool_calls: [
            {
              index,
              id: t.id,
              type: 'function',
              function: { name: t.function.name, arguments: '' },
            },
          ],
        }),
      );
      for (const args of chunks(
        t.function.arguments,
        response.stream?.chunkSize,
      ))
        events.push(
          chunk({ tool_calls: [{ index, function: { arguments: args } }] }),
        );
    });
  else
    for (const delta of chunks(text, response.stream?.chunkSize))
      events.push(chunk({ content: delta }));
  events.push(chunk({}, finish));
  if (request.body.stream_options?.include_usage)
    events.push(
      sse({ ...base, object: 'chat.completion.chunk', choices: [], usage }),
    );
  events.push(sse('[DONE]'));
  return { body, events };
}
export const openaiAdapter: ProviderAdapter = {
  id: 'openai',
  baseURLs: ['https://api.openai.com/v1'],
  parse: (r, b, base) => requestData('openai', r, b, base),
  render,
};
