import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { cp, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';
const exec = promisify(execFile);
it('renames a disposable package identity and documentation without touching this project', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mockmind-rename-'));
  try {
    await mkdir(join(dir, 'scripts'));
    for (const file of [
      'package.json',
      'pnpm-lock.yaml',
      'README.md',
      'scripts/rename.mjs',
    ])
      await cp(resolve(file), join(dir, file));
    await writeFile(
      join(dir, 'example.ts'),
      "import { createMockAI } from 'mockmind-local';\n",
    );
    const result = await exec(
      process.execPath,
      [join(dir, 'scripts', 'rename.mjs'), '@evaluation/mockmind-demo'],
      { cwd: dir },
    );
    expect(result.stdout).toContain('identity changed');
    expect(
      JSON.parse(await readFile(join(dir, 'package.json'), 'utf8')).name,
    ).toBe('@evaluation/mockmind-demo');
    expect(await readFile(join(dir, 'example.ts'), 'utf8')).toContain(
      "from '@evaluation/mockmind-demo'",
    );
    await expect(
      exec(
        process.execPath,
        [join(dir, 'scripts', 'rename.mjs'), 'INVALID NAME'],
        { cwd: dir },
      ),
    ).rejects.toMatchObject({ code: 1 });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
