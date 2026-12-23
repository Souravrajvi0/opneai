export const sse = (data: unknown, event?: string): string =>
  `${event ? `event: ${event}\n` : ''}data: ${typeof data === 'string' ? data : JSON.stringify(data)}\n\n`;
export function chunks(text: string, size = 4): string[] {
  if (!Number.isInteger(size) || size < 1)
    throw new Error('chunkSize must be a positive integer');
  const chars = Array.from(text);
  const result: string[] = [];
  for (let i = 0; i < chars.length; i += size)
    result.push(chars.slice(i, i + size).join(''));
  return result;
}
