import { AsyncLocalStorage } from 'node:async_hooks';
/** Only the explicitly supplied recording transport may bypass interception. */
export const liveRecording = new AsyncLocalStorage<boolean>();
