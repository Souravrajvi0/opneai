import type { AIRequest, Matcher } from '../types/index.js';
export function subset(actual: unknown, expected: unknown): boolean {
  if (Object.is(actual, expected)) return true;
  if (
    expected === null ||
    typeof expected !== 'object' ||
    actual === null ||
    typeof actual !== 'object'
  )
    return false;
  if (Array.isArray(expected))
    return (
      Array.isArray(actual) &&
      actual.length === expected.length &&
      expected.every((v, i) => subset(actual[i], v))
    );
  return Object.entries(expected).every(
    ([key, value]) =>
      Object.hasOwn(actual, key) &&
      subset((actual as Record<string, unknown>)[key], value),
  );
}
function textMatch(actual: string, expected: string | RegExp): boolean {
  if (typeof expected === 'string') return actual === expected;
  const regex = new RegExp(expected.source, expected.flags);
  return regex.test(actual);
}
export function matches(request: AIRequest, match: Matcher): boolean {
  if (typeof match === 'function') return match(request);
  if (typeof match === 'string' || match instanceof RegExp)
    return textMatch(request.prompt, match);
  return (
    (match.prompt === undefined || textMatch(request.prompt, match.prompt)) &&
    (match.model === undefined || textMatch(request.model, match.model)) &&
    (match.provider === undefined || request.provider === match.provider) &&
    (match.endpoint === undefined || request.endpoint === match.endpoint) &&
    (match.messages === undefined ||
      subset(request.messages, match.messages)) &&
    (match.body === undefined || subset(request.body, match.body)) &&
    (match.predicate === undefined || match.predicate(request))
  );
}
