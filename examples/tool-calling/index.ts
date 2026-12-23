import OpenAI from 'openai';
import { createOpneai } from '@souravrajvi/opneai';
const opneai = createOpneai().sequence([
  {
    toolCalls: [
      {
        id: 'call_weather',
        name: 'get_weather',
        arguments: { city: 'London' },
      },
    ],
  },
  { content: 'London is sunny.' },
]);
const client = new OpenAI({ apiKey: 'mock-key', fetch: opneai.fetch });
const messages: OpenAI.ChatCompletionMessageParam[] = [
  { role: 'user', content: 'Weather in London?' },
];
try {
  const first = await client.chat.completions.create({
    model: 'gpt-4o',
    messages,
    tools: [
      {
        type: 'function',
        function: {
          name: 'get_weather',
          parameters: {
            type: 'object',
            properties: { city: { type: 'string' } },
          },
        },
      },
    ],
  });
  const message = first.choices[0]!.message;
  messages.push(message);
  // Your application supplies the tool result. opneai never executes tools.
  messages.push({
    role: 'tool',
    tool_call_id: message.tool_calls![0]!.id,
    content: JSON.stringify({ conditions: 'sunny' }),
  });
  const second = await client.chat.completions.create({
    model: 'gpt-4o',
    messages,
  });
  console.log(second.choices[0]?.message.content);
  opneai.assert.calledTimes(2);
} finally {
  opneai.stop();
}
