const sensitive =
  /authorization|api[-_]?key|access[-_]?token|refresh[-_]?token|password|secret|cookie/i;
export function redact(value: unknown): unknown {
  if (typeof value === 'string')
    return value
      .replace(/\bBearer\s+[^\s"\\]+/gi, 'Bearer [REDACTED]')
      .replace(/\b(?:sk|AIza)[-_A-Za-z0-9]{8,}/g, '[REDACTED]');
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [
        k,
        sensitive.test(k) ? '[REDACTED]' : redact(v),
      ]),
    );
  return value;
}
export function redactWire(
  text: string,
  sanitize: (value: unknown) => unknown,
): string {
  try {
    return JSON.stringify(sanitize(JSON.parse(text)));
  } catch {
    /* SSE or plain text */
  }
  return text
    .split('\n')
    .map((line) => {
      if (!line.startsWith('data: ')) return String(sanitize(line));
      const data = line.slice(6);
      try {
        return `data: ${JSON.stringify(sanitize(JSON.parse(data)))}`;
      } catch {
        return `data: ${String(sanitize(data))}`;
      }
    })
    .join('\n');
}
