import { createServer, type Server } from 'node:http';
import { once } from 'node:events';
import type { Opneai } from '../core/engine.js';
import { createOpneai } from '../core/engine.js';

/** Ports that the Fetch spec forbids clients from requesting. */
const FETCH_BLOCKED_PORTS = new Set([
  1, 7, 9, 11, 13, 15, 17, 19, 20, 21, 22, 23, 25, 37, 42, 43, 53, 69, 77, 79,
  87, 95, 101, 102, 103, 104, 109, 110, 111, 113, 115, 117, 119, 123, 135, 137,
  139, 143, 161, 179, 389, 427, 465, 512, 513, 514, 515, 526, 530, 531, 532,
  540, 548, 554, 556, 563, 587, 601, 636, 989, 990, 993, 995, 1719, 1720, 1723,
  2049, 3659, 4045, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669, 6697,
  10080,
]);

async function listen(
  server: Server,
  port: number,
  host: string,
): Promise<number> {
  server.listen(port, host);
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Unable to determine server port');
  return address.port;
}

async function closeServer(server: Server): Promise<void> {
  server.closeAllConnections();
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
}

function rewriteLocalPath(
  opneai: Opneai,
  pathname: string,
  search: string,
): string | undefined {
  const match = opneai
    .bases()
    .map((baseURL) => {
      const path = new URL(baseURL).pathname.replace(/\/$/, '') || '';
      return { baseURL, path };
    })
    .filter(
      ({ path }) =>
        pathname === path ||
        pathname.startsWith(`${path}/`) ||
        (path === '' && pathname.startsWith('/')),
    )
    .sort((a, b) => b.path.length - a.path.length)[0];
  if (!match) return undefined;
  const suffix = pathname.slice(match.path.length);
  return `${match.baseURL.replace(/\/$/, '')}${suffix}${search}`;
}
export async function createOpneaiServer(
  options: {
    port?: number;
    host?: string;
    opneai?: Opneai;
    maxBodyBytes?: number;
  } = {},
) {
  const host = options.host ?? '127.0.0.1';
  const opneai = options.opneai ?? createOpneai();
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
      const target = new URL(incoming.url ?? '/', 'http://opneai.local');
      const rewritten = rewriteLocalPath(
        opneai,
        target.pathname,
        target.search,
      );
      if (!rewritten) {
        outgoing.writeHead(404, { 'content-type': 'application/json' });
        outgoing.end(
          JSON.stringify({
            error: { message: 'opneai has no adapter for this path' },
          }),
        );
        return;
      }
      const headers = new Headers();
      for (const [key, value] of Object.entries(incoming.headers))
        if (value)
          headers.set(key, Array.isArray(value) ? value.join(', ') : value);
      const method = incoming.method ?? 'GET';
      const response = await opneai.fetch(rewritten, {
        method,
        headers,
        body: ['GET', 'HEAD'].includes(method)
          ? undefined
          : Buffer.concat(parts),
        signal: abort.signal,
      });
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
            error: { message: 'opneai rejected the request' },
          }),
        );
      } else outgoing.destroy();
    }
  });
  server.requestTimeout = 30_000;
  const requested = options.port ?? 0;
  if (requested !== 0 && FETCH_BLOCKED_PORTS.has(requested))
    throw new Error(
      `Port ${requested} is blocked by the Fetch specification; choose another port`,
    );
  let bound = await listen(server, requested, host);
  for (let attempt = 0; requested === 0 && FETCH_BLOCKED_PORTS.has(bound);) {
    if (++attempt > 20)
      throw new Error('Unable to bind a Fetch-compatible local port');
    await closeServer(server);
    bound = await listen(server, 0, host);
  }
  return {
    server,
    opneai,
    url: `http://${host.includes(':') ? `[${host}]` : host}:${bound}/v1`,
    close: async (): Promise<void> => {
      opneai.stop();
      await closeServer(server);
    },
  };
}
