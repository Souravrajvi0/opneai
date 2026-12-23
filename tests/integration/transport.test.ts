import { afterEach, expect, it } from 'vitest';
import { createServer, request as httpRequest } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import OpenAI from 'openai';
import {
  createOpneai,
  createOpneaiServer,
  openaiAdapter,
  type Opneai,
} from '../../src/index.js';
import { setupOpneai } from '../../src/testing.js';
const mocks: Opneai[] = [];
const cleanups: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  mocks.forEach((m) => m.stop());
  mocks.length = 0;
  for (const cleanup of cleanups.splice(0)) await cleanup();
});
const url = 'https://api.openai.com/v1/chat/completions';
it('restores fetch and HTTP handlers and refuses conflicting global owners', async () => {
  const original = globalThis.fetch;
  const originalRequest = httpRequest;
  const mock = createOpneai().fallback('test');
  mocks.push(mock);
  mock.start();
  expect(() => createOpneai().start()).toThrow('Another global');
  expect((await fetch(url, { method: 'POST', body: '{}' })).status).toBe(200);
  mock.stop();
  mock.stop();
  expect(globalThis.fetch).toBe(original);
  expect(httpRequest).toBe(originalRequest);
  const other = createOpneai().start();
  mocks.push(other);
  other.stop();
});
it('intercepts node:http requests as well as fetch', async () => {
  const mock = createOpneai({
    endpoints: [
      { baseURL: 'http://mock-provider.test/v1', adapter: openaiAdapter },
    ],
  })
    .fallback('HTTP works')
    .start();
  mocks.push(mock);
  const response = await new Promise<string>((resolve, reject) => {
    const req = httpRequest(
      'http://mock-provider.test/v1/chat/completions',
      { method: 'POST' },
      (res) => {
        let text = '';
        res.on('data', (data) => (text += data));
        res.on('end', () => resolve(text));
      },
    );
    req.on('error', reject);
    req.end('{}');
  });
  expect(JSON.parse(response).choices[0].message.content).toBe('HTTP works');
  mock.assert.calledTimes(1);
});
it('leaves unrelated traffic untouched while failing closed for configured endpoints', async () => {
  const server = createServer((_req, res) => res.end('unrelated'));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  cleanups.push(
    () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  );
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('missing address');
  const mock = createOpneai().start();
  mocks.push(mock);
  expect(
    await (await fetch(`http://127.0.0.1:${address.port}/unrelated`)).text(),
  ).toBe('unrelated');
  expect((await fetch(url, { method: 'POST', body: '{}' })).status).toBe(501);
  mock.assert.calledTimes(1);
});
it('propagates network failures through the global interceptor', async () => {
  const mock = createOpneai().error('connection_reset').start();
  mocks.push(mock);
  await expect(fetch(url, { method: 'POST', body: '{}' })).rejects.toThrow();
});
it('records through an explicit live transport with global interception without recursion', async () => {
  let calls = 0;
  const server = createServer((_req, res) => {
    calls++;
    res.setHeader('content-type', 'application/json');
    res.end('{"live":true}');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  cleanups.push(
    () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  );
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('missing address');
  const dir = await mkdtemp(join(tmpdir(), 'opneai-live-'));
  cleanups.push(() => rm(dir, { recursive: true, force: true }));
  const baseURL = `http://127.0.0.1:${address.port}/v1`;
  const transport = globalThis.fetch.bind(globalThis);
  const mock = createOpneai({
    mode: 'record',
    fixturesDir: dir,
    endpoints: [{ baseURL, adapter: openaiAdapter }],
    record: { allowLive: true, transport },
  }).start();
  mocks.push(mock);
  expect(
    await (
      await fetch(`${baseURL}/chat/completions`, { method: 'POST', body: '{}' })
    ).json(),
  ).toEqual({ live: true });
  expect(calls).toBe(1);
  mock.assert.calledTimes(1);
});
it('provides a localhost server that works with OpenAI SDK text and streams', async () => {
  const mock = createOpneai().fallback('Local response');
  const server = await createOpneaiServer({ opneai: mock });
  cleanups.push(server.close);
  const client = new OpenAI({ apiKey: 'mock-key', baseURL: server.url });
  const params = {
    model: 'm',
    messages: [{ role: 'user' as const, content: 'hello' }],
  };
  expect(
    (await client.chat.completions.create(params)).choices[0]?.message.content,
  ).toBe('Local response');
  expect(
    (await client.chat.completions.stream(params).finalChatCompletion())
      .choices[0]?.message.content,
  ).toBe('Local response');
  expect((await fetch(server.url + '/chat/completions')).status).toBe(405);
  expect(
    (
      await fetch(server.url + '/chat/completions', {
        method: 'POST',
        body: 'invalid',
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await fetch(server.url + '/chat/completions', {
        method: 'POST',
        body: 'x'.repeat(1024 * 1024 + 1),
      })
    ).status,
  ).toBe(413);
  expect((await fetch(server.url.replace(/\/v1$/, '/unknown'))).status).toBe(
    404,
  );
});
it('starts an empty server with no fallback', async () => {
  const server = await createOpneaiServer();
  cleanups.push(server.close);
  expect(
    (
      await fetch(`${server.url}/chat/completions`, {
        method: 'POST',
        body: '{}',
      })
    ).status,
  ).toBe(501);
});
it('registers framework hooks for automatic isolation and teardown', async () => {
  const mock = createOpneai();
  mocks.push(mock);
  let before: () => void = () => {};
  let after: () => void = () => {};
  setupOpneai(mock, {
    beforeEach: (fn) => {
      before = fn;
    },
    afterEach: (fn) => {
      after = fn;
    },
  });
  before();
  mock.fallback('yes');
  await (await fetch(url, { method: 'POST', body: '{}' })).text();
  after();
  expect(mock.callCount()).toBe(1);
  before();
  expect(mock.callCount()).toBe(0);
  expect((await fetch(url, { method: 'POST', body: '{}' })).status).toBe(501);
  after();
});
