import {
  mkdir,
  readFile,
  readdir,
  writeFile,
  link,
  unlink,
} from 'node:fs/promises';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import type { Fixture } from '../types/index.js';
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object')
    return `{${Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`)
      .join(',')}}`;
  return JSON.stringify(value);
}
export const fixtureKey = (value: unknown): string =>
  createHash('sha256').update(canonical(value)).digest('hex');
export function validateFixture(value: unknown): asserts value is Fixture {
  const f = value as Fixture;
  if (
    !f ||
    f.version !== 1 ||
    !/^[a-f0-9]{64}$/.test(f.key) ||
    f.request === undefined ||
    !f.response ||
    !Number.isInteger(f.response.status) ||
    f.response.status < 200 ||
    f.response.status > 599 ||
    typeof f.response.body !== 'string' ||
    !f.response.headers ||
    typeof f.response.headers !== 'object' ||
    Object.values(f.response.headers).some((v) => typeof v !== 'string') ||
    (f.response.chunks !== undefined &&
      (!Array.isArray(f.response.chunks) ||
        f.response.chunks.some(
          (c) =>
            typeof c.text !== 'string' ||
            !Number.isFinite(c.delay) ||
            c.delay < 0,
        ) ||
        f.response.chunks.map((c) => c.text).join('') !== f.response.body))
  )
    throw new Error('Invalid fixture schema (expected version 1)');
  if (fixtureKey(f.request) !== f.key)
    throw new Error('Fixture key does not match request');
}
export async function writeFixture(
  dir: string,
  fixture: Fixture,
): Promise<void> {
  validateFixture(fixture);
  await mkdir(dir, { recursive: true });
  const temp = join(dir, `.${randomUUID()}.tmp`);
  try {
    await writeFile(temp, `${JSON.stringify(fixture, null, 2)}\n`, {
      flag: 'wx',
      mode: 0o600,
    });
    await link(temp, join(dir, `${fixture.key}.json`));
  } finally {
    await unlink(temp).catch(() => {});
  }
}
export async function readFixture(dir: string, key: string): Promise<Fixture> {
  if (!/^[a-f0-9]{64}$/.test(key)) throw new Error('Invalid fixture key');
  const value: unknown = JSON.parse(
    await readFile(join(dir, `${key}.json`), 'utf8'),
  );
  validateFixture(value);
  if (value.key !== key) throw new Error('Fixture filename mismatch');
  return value;
}
export async function listFixtures(dir: string): Promise<string[]> {
  return (await readdir(dir)).filter((n) => n.endsWith('.json')).sort();
}
