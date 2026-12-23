import type { Body, ErrorKind, ErrorOptions } from '../types/index.js';

const STATUS: Partial<Record<ErrorKind, number>> = {
  rate_limit: 429,
  authentication: 401,
  forbidden: 403,
  not_found: 404,
  context_length_exceeded: 400,
  server_error: 500,
  unavailable: 503,
};

function statusOf(kind: ErrorKind, options: ErrorOptions): number {
  return options.status ?? STATUS[kind] ?? 503;
}

function openaiBody(kind: ErrorKind, message: string): Body {
  return {
    error: {
      message,
      type: kind,
      code: kind,
      param: null,
    },
  };
}

function anthropicType(kind: ErrorKind, status: number): string {
  if (kind === 'authentication' || status === 401)
    return 'authentication_error';
  if (kind === 'forbidden' || status === 403) return 'permission_error';
  if (kind === 'not_found' || status === 404) return 'not_found_error';
  if (kind === 'rate_limit' || status === 429) return 'rate_limit_error';
  if (kind === 'unavailable' || status === 503) return 'overloaded_error';
  if (status >= 500) return 'api_error';
  return 'invalid_request_error';
}

function geminiStatus(kind: ErrorKind, status: number): string {
  if (kind === 'authentication' || status === 401) return 'UNAUTHENTICATED';
  if (kind === 'forbidden' || status === 403) return 'PERMISSION_DENIED';
  if (kind === 'not_found' || status === 404) return 'NOT_FOUND';
  if (kind === 'rate_limit' || status === 429) return 'RESOURCE_EXHAUSTED';
  if (kind === 'unavailable' || status === 503) return 'UNAVAILABLE';
  if (status >= 500) return 'INTERNAL';
  return 'INVALID_ARGUMENT';
}

export function errorBody(
  kind: ErrorKind,
  options: ErrorOptions = {},
  provider = 'openai',
): Body {
  const status = statusOf(kind, options);
  const message = options.message ?? `Simulated ${kind}`;
  if (provider === 'anthropic')
    return {
      type: 'error',
      error: { type: anthropicType(kind, status), message },
    };
  if (provider === 'gemini')
    return {
      error: {
        code: status,
        message,
        status: geminiStatus(kind, status),
      },
    };
  return openaiBody(kind, message);
}

export function errorResponse(
  kind: ErrorKind,
  options: ErrorOptions = {},
  provider = 'openai',
): Response {
  const status = statusOf(kind, options);
  return Response.json(errorBody(kind, options, provider), {
    status,
    headers: {
      ...(status === 429 ? { 'retry-after': '0' } : {}),
      ...options.headers,
    },
  });
}
