import { createServer } from 'node:http';
import { once } from 'node:events';
import type { MockAI } from '../core/engine.js';
import { createMockAI } from '../core/engine.js';
import { openaiAdapter } from '../providers/openai/index.js';
export async function createMockServer(
  options: {
    port?: number;
    host?: string;
    mock?: MockAI;
    maxBodyBytes?: number;
  } = {},
) {
  const host = options.host ?? '127.0.0.1';
  const mock =
    options.mock ??
    createMockAI({
      endpoints: [
        { baseURL: 'http://mockmind.local/v1', adapter: openaiAdapter },
      ],
    });
  const server = createServer(async (incoming, outgoing) => {
    const abort = new AbortController();
    outgoing.on('close', () => abort.abort());
    try {
      const parts: Buffer[] = [];
      let size = 0;
      for await (const part of incoming) {
        const buffer = Buffer.from(part);
        size += buffer.length;
        if (size > (options.maxBodyBytes ?? 1024 * 1024)) {
          outgoing.writeHead(413);
          outgoing.end();
          return;
        }
        parts.push(buffer);
      }
      // Never honor a client-controlled Host header or absolute-form target as an upstream URL.
      const target = new URL(incoming.url ?? '/', 'http://mockmind.local');
      const headers = new Headers();
      for (const [key, value] of Object.entries(incoming.headers))
        if (value)
          headers.set(key, Array.isArray(value) ? value.join(', ') : value);
      const method = incoming.method ?? 'GET';
      const response = await mock.fetch(
        `http://mockmind.local${target.pathname}${target.search}`,
        {
          method,
          headers,
          body: ['GET', 'HEAD'].includes(method)
            ? undefined
            : Buffer.concat(parts),
          signal: abort.signal,
        },
      );
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      const reader = response.body?.getReader();
      try {
        while (reader) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!outgoing.write(value))
            await once(outgoing, 'drain', { signal: abort.signal });
        }
      } finally {
        reader?.releaseLock();
      }
      outgoing.end();
    } catch {
      if (!outgoing.headersSent) {
        outgoing.writeHead(400, { 'content-type': 'application/json' });
        outgoing.end(
          JSON.stringify({
            error: { message: 'MockMind rejected the request' },
          }),
        );
      } else outgoing.destroy();
    }
  });
  server.requestTimeout = 30_000;
  server.listen(options.port ?? 0, host);
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Unable to determine server port');
  return {
    server,
    mock,
    url: `http://${host.includes(':') ? `[${host}]` : host}:${address.port}/v1`,
    close: async (): Promise<void> => {
      mock.stop();
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    },
  };
}
