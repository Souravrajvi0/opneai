import type { AIRequest, Fixture, OpneaiOptions } from '../types/index.js';
import { fixtureKey, readFixture, writeFixture } from './fixtures.js';
import { redactWire } from './redaction.js';
import { wait } from '../simulation/latency.js';
import { liveRecording } from '../transport/live-context.js';
export async function recordedResponse(
  request: Request,
  data: AIRequest,
  options: OpneaiOptions,
  sanitize: (v: unknown) => unknown,
  observe?: (fixture: Fixture) => void,
): Promise<Response> {
  const identity = sanitize(
    Object.fromEntries(
      (options.matchingFields ?? ['provider', 'endpoint', 'model', 'body']).map(
        (k) => [k, data[k]],
      ),
    ),
  );
  const key = fixtureKey(identity);
  const dir = options.fixturesDir!;
  if (options.mode === 'replay') {
    const fixture = await readFixture(dir, key).catch((cause: unknown) => {
      throw new Error(
        `No valid replay fixture for ${key}; live requests are disabled`,
        { cause },
      );
    });
    observe?.(fixture);
    const frames = fixture.response.chunks;
    let index = 0;
    const cancel = new AbortController();
    const signal = AbortSignal.any([request.signal, cancel.signal]);
    const body = frames
      ? new ReadableStream<Uint8Array>(
          {
            async pull(controller) {
              try {
                const frame = frames[index++];
                if (!frame) {
                  controller.close();
                  return;
                }
                await wait(frame.delay, signal);
                controller.enqueue(new TextEncoder().encode(frame.text));
              } catch (error) {
                controller.error(error);
              }
            },
            cancel() {
              cancel.abort();
            },
          },
          { highWaterMark: 0 },
        )
      : fixture.response.body;
    return new Response(
      [204, 205, 304].includes(fixture.response.status) ? null : body,
      { status: fixture.response.status, headers: fixture.response.headers },
    );
  }
  const response = await liveRecording.run(true, () =>
    options.record!.transport(new Request(request, { redirect: 'error' })),
  );
  const reader = response.body?.getReader();
  const decoder = new TextDecoder();
  const captured: { text: string; delay: number }[] = [];
  let last = performance.now();
  try {
    while (reader) {
      const { done, value } = await reader.read();
      if (done) break;
      const now = performance.now();
      captured.push({
        text: decoder.decode(value, { stream: true }),
        delay: now - last,
      });
      last = now;
    }
  } finally {
    reader?.releaseLock();
  }
  const tail = decoder.decode();
  if (tail) captured.push({ text: tail, delay: 0 });
  const body = redactWire(captured.map((c) => c.text).join(''), sanitize);
  // Redact the complete payload before restoring approximate transport chunk boundaries.
  let offset = 0;
  const stream = response.headers
    .get('content-type')
    ?.includes('text/event-stream');
  const frames = captured.map((c, i) => {
    let end =
      i === captured.length - 1
        ? body.length
        : Math.min(body.length, offset + c.text.length);
    if (end > 0 && /[\uD800-\uDBFF]/.test(body[end - 1]!)) end++;
    const frame = { text: body.slice(offset, end), delay: c.delay };
    offset = end;
    return frame;
  });
  const headers = sanitize(
    Object.fromEntries(
      [...response.headers].filter(
        ([k]) =>
          ![
            'content-length',
            'content-encoding',
            'transfer-encoding',
            'set-cookie',
          ].includes(k),
      ),
    ),
  ) as Record<string, string>;
  const fixture: Fixture = {
    version: 1,
    key,
    request: identity,
    response: {
      status: response.status,
      headers,
      body,
      ...(stream ? { chunks: frames } : {}),
    },
  };
  await writeFixture(dir, fixture);
  observe?.(fixture);
  return new Response([204, 205, 304].includes(response.status) ? null : body, {
    status: response.status,
    headers,
  });
}
