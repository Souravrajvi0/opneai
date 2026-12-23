import type { ErrorKind, ErrorOptions } from '../types/index.js';
export function errorResponse(
  kind: ErrorKind,
  options: ErrorOptions = {},
): Response {
  const status =
    options.status ??
    (
      {
        rate_limit: 429,
        authentication: 401,
        context_length_exceeded: 400,
        server_error: 500,
      } as Partial<Record<ErrorKind, number>>
    )[kind] ??
    503;
  return Response.json(
    {
      error: {
        message: options.message ?? `Simulated ${kind}`,
        type: kind,
        code: kind,
      },
      type: 'error',
    },
    {
      status,
      headers: {
        ...(status === 429 ? { 'retry-after': '0' } : {}),
        ...options.headers,
      },
    },
  );
}
