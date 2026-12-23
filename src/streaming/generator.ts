import { wait } from '../simulation/latency.js';
import type { StreamOptions } from '../types/index.js';
export function eventStream(
  events: string[],
  options: StreamOptions = {},
  signal?: AbortSignal,
): ReadableStream<Uint8Array> {
  const controller = new AbortController();
  const abort = () => controller.abort(signal?.reason);
  if (signal?.aborted) abort();
  else signal?.addEventListener('abort', abort, { once: true });
  let index = 0;
  const cleanup = () => signal?.removeEventListener('abort', abort);
  return new ReadableStream(
    {
      async pull(output) {
        try {
          if (controller.signal.aborted) throw controller.signal.reason;
          if (
            options.interruptAfter !== undefined &&
            index >= options.interruptAfter
          )
            throw new TypeError('Simulated stream interruption');
          if (index >= events.length) {
            cleanup();
            output.close();
            return;
          }
          await wait(
            index === 0
              ? (options.timeToFirstToken ?? 0)
              : (options.delay ?? 0),
            controller.signal,
          );
          output.enqueue(new TextEncoder().encode(events[index++]!));
        } catch (error) {
          cleanup();
          output.error(error);
        }
      },
      cancel() {
        cleanup();
        controller.abort(new DOMException('Stream cancelled', 'AbortError'));
      },
    },
    { highWaterMark: 0 },
  );
}
