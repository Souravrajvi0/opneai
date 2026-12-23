import type { ProviderAdapter } from '../../types/index.js';
import { openaiAdapter } from '../openai/index.js';
import { requestData } from '../common.js';
export function compatibleAdapter(
  id = 'compatible',
  baseURLs: string[] = [],
): ProviderAdapter {
  return {
    id,
    baseURLs,
    parse: (r, b, base) => requestData(id, r, b, base),
    render: openaiAdapter.render,
  };
}
export const groqAdapter = compatibleAdapter('groq', [
  'https://api.groq.com/openai/v1',
]);
export const ollamaAdapter = compatibleAdapter('ollama', [
  'http://localhost:11434/v1',
]);
export const openrouterAdapter = compatibleAdapter('openrouter', [
  'https://openrouter.ai/api/v1',
]);
