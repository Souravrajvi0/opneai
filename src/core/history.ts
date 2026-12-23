import type { Body } from '../types/index.js';
/** Read usage metadata without changing a recorded provider payload. */
export function responseSummary(text: string): {
  response: unknown;
  usage?: unknown;
} {
  try {
    const response = JSON.parse(text) as Body | null;
    return { response, usage: response?.usage ?? response?.usageMetadata };
  } catch {
    /* SSE or non-JSON response */
  }
  let usage: Body | undefined;
  for (const line of text.split('\n')) {
    if (!line.startsWith('data: ')) continue;
    try {
      const event = JSON.parse(line.slice(6)) as Body;
      const next =
        event.usage ??
        event.usageMetadata ??
        event.response?.usage ??
        event.message?.usage;
      if (next && typeof next === 'object') usage = { ...usage, ...next };
    } catch {
      /* Completion sentinel or partial event */
    }
  }
  return { response: text, usage };
}
