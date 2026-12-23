import { BatchInterceptor } from '@mswjs/interceptors';
import { ClientRequestInterceptor } from '@mswjs/interceptors/ClientRequest';
import { FetchInterceptor } from '@mswjs/interceptors/fetch';
import { XMLHttpRequestInterceptor } from '@mswjs/interceptors/XMLHttpRequest';
import type { Fetch } from '../types/index.js';
import { liveRecording } from './live-context.js';
import { syncBuiltinESMExports } from 'node:module';
let owner: object | undefined;
export function installInterceptor(
  token: object,
  matches: (url: string) => boolean,
  fetch: Fetch,
): () => void {
  if (owner)
    throw new Error(
      'Another global MockMind interceptor is active; use isolated mock.fetch for concurrent instances',
    );
  const interceptor = new BatchInterceptor({
    name: 'mockmind',
    interceptors: [
      new ClientRequestInterceptor(),
      new FetchInterceptor(),
      new XMLHttpRequestInterceptor(),
    ],
  });
  interceptor.on('request', async ({ request, controller }) => {
    if (liveRecording.getStore() || !matches(request.url)) return;
    try {
      controller.respondWith(await fetch(request));
    } catch (error) {
      controller.errorWith(
        error instanceof Error ? error : new Error(String(error)),
      );
    }
  });
  interceptor.apply();
  syncBuiltinESMExports();
  owner = token;
  return () => {
    interceptor.dispose();
    syncBuiltinESMExports();
    if (owner === token) owner = undefined;
  };
}
