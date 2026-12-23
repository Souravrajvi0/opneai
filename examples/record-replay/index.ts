import OpenAI from 'openai';
import { createOpneai, type OpneaiOptions } from '@souravrajvi/opneai';
/** Recording is a separate explicit call with a developer-provided transport. */
export function record(transport: typeof fetch, fixturesDir: string) {
  return createOpneai({
    mode: 'record',
    fixturesDir,
    record: { allowLive: true, transport },
  });
}
export async function replay(
  fixturesDir: string,
  matchingFields?: OpneaiOptions['matchingFields'],
) {
  const opneai = createOpneai({ mode: 'replay', fixturesDir, matchingFields });
  const client = new OpenAI({ apiKey: 'mock-key', fetch: opneai.fetch });
  try {
    return await client.chat.completions.create({
      model: 'gpt-4o',
      messages: [{ role: 'user', content: 'Hello' }],
    });
  } finally {
    opneai.stop();
  }
}
