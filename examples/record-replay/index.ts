import OpenAI from 'openai';
import { createMockAI, type MockOptions } from 'mockmind-local';
/** Recording is a separate explicit call with a developer-provided transport. */
export function record(transport: typeof fetch, fixturesDir: string) {
  return createMockAI({
    mode: 'record',
    fixturesDir,
    record: { allowLive: true, transport },
  });
}
export async function replay(
  fixturesDir: string,
  matchingFields?: MockOptions['matchingFields'],
) {
  const mock = createMockAI({ mode: 'replay', fixturesDir, matchingFields });
  const client = new OpenAI({ apiKey: 'mock-key', fetch: mock.fetch });
  try {
    return await client.chat.completions.create({
      model: 'gpt-4o',
      messages: [{ role: 'user', content: 'Hello' }],
    });
  } finally {
    mock.stop();
  }
}
