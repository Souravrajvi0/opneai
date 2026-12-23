import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createMockAI,
  readFixture,
  listFixtures,
  validateFixture,
  type MockAI,
} from '../../src/index.js';
import {
  canonical,
  fixtureKey,
  writeFixture,
} from '../../src/recording/fixtures.js';
let dir: string;
const mocks: MockAI[] = [];
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'mockmind-fixtures-'));
});
afterEach(async () => {
  mocks.forEach((m) => m.stop());
  mocks.length = 0;
  await rm(dir, { recursive: true, force: true });
});
const url = 'https://api.openai.com/v1/chat/completions';
const send = (
  mock: MockAI,
  body: unknown = {
    model: 'm',
    messages: [{ role: 'user', content: 'hello' }],
  },
) =>
  mock.fetch(url, {
    method: 'POST',
    headers: { authorization: 'Bearer do-not-save' },
    body: JSON.stringify(body),
  });
function recorder(transport: typeof fetch, extra = {}) {
  const mock = createMockAI({
    mode: 'record',
    fixturesDir: dir,
    record: { allowLive: true, transport },
    ...extra,
  });
  mocks.push(mock);
  return mock;
}
function replay(extra = {}) {
  const mock = createMockAI({ mode: 'replay', fixturesDir: dir, ...extra });
  mocks.push(mock);
  return mock;
}
it('records versioned fixtures, redacts headers and replays without a transport', async () => {
  const live = vi.fn<typeof fetch>(async (request) => {
    expect(new Request(request).headers.get('authorization')).toBe(
      'Bearer do-not-save',
    );
    return Response.json(
      { choices: [{ message: { content: 'answer' } }], api_key: 'private' },
      { headers: { 'x-api-key': 'private', 'set-cookie': 'private' } },
    );
  });
  const mock = recorder(live);
  const response = await send(mock);
  expect((await response.json()).api_key).toBe('[REDACTED]');
  expect(live).toHaveBeenCalledTimes(1);
  const files = await listFixtures(dir);
  expect(files).toHaveLength(1);
  const fixture = await readFixture(dir, files[0]!.slice(0, -5));
  expect(fixture.version).toBe(1);
  const saved = await readFile(join(dir, files[0]!), 'utf8');
  expect(saved).not.toContain('private');
  expect(saved).not.toContain('do-not-save');
  expect(saved).not.toContain('set-cookie');
  const offline = replay();
  const r = await send(offline);
  expect((await r.json()).choices[0].message.content).toBe('answer');
  offline.assert.calledTimes(1);
  await expect(send(offline, { model: 'other' })).rejects.toThrow(
    'live requests are disabled',
  );
  expect(offline.lastRequest()?.unmatched).toBe(true);
});
it('never overwrites an existing recording and cleans temporary files', async () => {
  const live = vi.fn<typeof fetch>(async () => Response.json({ ok: true }));
  const mock = recorder(live);
  await (await send(mock)).text();
  await expect(send(mock)).rejects.toMatchObject({ code: 'EEXIST' });
  expect(await readdir(dir)).toHaveLength(1);
});
it('matches deterministically independent of property ordering and supports configurable fields', async () => {
  expect(
    canonical({ b: 1, a: [2, { z: 0, y: null }], ignored: undefined }),
  ).toBe(canonical({ a: [2, { y: null, z: 0 }], b: 1 }));
  const mock = recorder(async () => Response.json({ ok: true }), {
    matchingFields: ['provider', 'endpoint', 'model'],
  });
  await (await send(mock, { model: 'm', messages: [] })).text();
  expect(
    (
      await send(
        replay({ matchingFields: ['provider', 'endpoint', 'model'] }),
        { messages: [{ content: 'different' }], model: 'm' },
      )
    ).status,
  ).toBe(200);
});
it('redacts whole SSE payloads even when secret fields span transport chunks, preserving timings', async () => {
  const full =
    'data: {"api_key":"super-secret","text":"🌍"}\n\ndata: [DONE]\n\n';
  const bytes = new TextEncoder().encode(full);
  let index = 0;
  const mock = recorder(
    async () =>
      new Response(
        new ReadableStream<Uint8Array>({
          pull(controller) {
            if (index >= bytes.length) {
              controller.close();
              return;
            }
            controller.enqueue(bytes.slice(index, index + 3));
            index += 3;
          },
        }),
        { headers: { 'content-type': 'text/event-stream' } },
      ),
  );
  const request = { model: 'm', stream: true, messages: [] };
  expect(await (await send(mock, request)).text()).not.toContain(
    'super-secret',
  );
  const fixture = JSON.parse(
    await readFile(join(dir, (await listFixtures(dir))[0]!), 'utf8'),
  );
  expect(fixture.response.chunks.length).toBeGreaterThan(1);
  expect(fixture.response.body).toContain('🌍');
  expect(fixture.response.body).not.toContain('super-secret');
  const offline = replay();
  expect(await (await send(offline, request)).text()).toBe(
    fixture.response.body,
  );
  expect(offline.lastRequest()?.response).toBe(fixture.response.body);
});
it('supports custom sensitive-content redaction and plain text', async () => {
  const custom = (value: unknown) =>
    JSON.parse(JSON.stringify(value).replaceAll('private-email', '[EMAIL]'));
  const mock = recorder(
    async () => new Response('private-email Bearer credential'),
    { redact: custom },
  );
  expect(await (await send(mock)).text()).toBe('[EMAIL] Bearer [REDACTED]');
  expect(
    JSON.stringify(
      await readFile(join(dir, (await listFixtures(dir))[0]!), 'utf8'),
    ),
  ).not.toContain('private-email');
});
it('validates fixture versions, keys, status, headers and chunk schemas', async () => {
  const request = { model: 'm' };
  const key = fixtureKey(request);
  const valid = {
    version: 1,
    key,
    request,
    response: { status: 200, headers: {}, body: '' },
  };
  expect(() => validateFixture(valid)).not.toThrow();
  for (const invalid of [
    null,
    {},
    { ...valid, version: 2 },
    { ...valid, key: 'invalid' },
    { ...valid, key: 'a'.repeat(64) },
    { ...valid, response: { status: 100, headers: {}, body: '' } },
    { ...valid, response: { status: 200, headers: { test: 1 }, body: '' } },
    {
      ...valid,
      response: { ...valid.response, chunks: [{ text: 'mismatch', delay: 0 }] },
    },
    {
      ...valid,
      response: { ...valid.response, chunks: [{ text: '', delay: -1 }] },
    },
  ])
    expect(() => validateFixture(invalid)).toThrow();
  await expect(readFixture(dir, '../secret')).rejects.toThrow('key');
  await writeFile(
    join(dir, `${key}.json`),
    JSON.stringify({ ...valid, version: 9 }),
  );
  await expect(readFixture(dir, key)).rejects.toThrow('schema');
  await writeFile(join(dir, `${'b'.repeat(64)}.json`), JSON.stringify(valid));
  await expect(readFixture(dir, 'b'.repeat(64))).rejects.toThrow('filename');
});
it('preserves no-content responses and supports cancelled replay streams', async () => {
  const mock = recorder(async () => new Response(null, { status: 204 }));
  expect((await send(mock)).status).toBe(204);
  expect((await send(replay())).status).toBe(204);
  const request = {
    provider: 'openai',
    endpoint: '/chat/completions',
    model: 'stream',
    body: { model: 'stream' },
  };
  await writeFixture(dir, {
    version: 1,
    key: fixtureKey(request),
    request,
    response: {
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
      body: 'ab',
      chunks: [
        { text: 'a', delay: 0 },
        { text: 'b', delay: 10000 },
      ],
    },
  });
  const response = await send(replay(), { model: 'stream' });
  const reader = response.body!.getReader();
  await reader.read();
  await reader.cancel();
});
