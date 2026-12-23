import type { AIRequest, Body } from '../types/index.js';
export function requestData(
  provider: string,
  request: Request,
  body: Body,
  baseURL: string,
): AIRequest {
  const url = new URL(request.url);
  const endpoint =
    url.pathname.slice(new URL(baseURL).pathname.replace(/\/$/, '').length) ||
    '/';
  const messages: Body[] =
    body.messages ??
    body.contents ??
    (Array.isArray(body.input) ? body.input : []);
  const last = [...messages].reverse().find((m) => m.role === 'user');
  const content = last?.content ?? last?.parts ?? '';
  const prompt =
    typeof body.input === 'string'
      ? body.input
      : typeof content === 'string'
        ? content
        : Array.isArray(content)
          ? content.map((p: Body) => p.text ?? '').join('')
          : '';
  return {
    provider,
    endpoint,
    url: `${url.origin}${url.pathname}`,
    model:
      body.model ??
      decodeURIComponent(url.pathname.match(/models\/([^:]+)/)?.[1] ?? ''),
    prompt,
    messages,
    body,
    headers: Object.fromEntries(request.headers),
  };
}
