import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, expect, it } from 'vitest';
const exec = promisify(execFile);
const cli = resolve('dist/cli/index.js');
const dirs: string[] = [];
async function temp() {
  const dir = await mkdtemp(join(tmpdir(), 'mockmind-cli-'));
  dirs.push(dir);
  return dir;
}
afterEach(async () => {
  for (const dir of dirs.splice(0))
    await rm(dir, { recursive: true, force: true });
});
it('prints help and performs a real offline self-test', async () => {
  expect((await exec(process.execPath, [cli, '--help'])).stdout).toContain(
    'fixtures',
  );
  expect((await exec(process.execPath, [cli, 'doctor'])).stdout).toContain(
    'offline transport OK',
  );
});
it('initializes examples without overwriting developer files', async () => {
  const cwd = await temp();
  expect(
    (await exec(process.execPath, [cli, 'init'], { cwd })).stdout,
  ).toContain('Created');
  const example = await readFile(join(cwd, 'mockmind.example.mjs'), 'utf8');
  expect(example).toContain('createMockAI');
  await writeFile(join(cwd, 'mockmind.config.json'), 'do not overwrite');
  expect(
    (await exec(process.execPath, [cli, 'init'], { cwd })).stdout,
  ).toContain('Kept existing');
  expect(await readFile(join(cwd, 'mockmind.config.json'), 'utf8')).toBe(
    'do not overwrite',
  );
  expect(
    (await exec(process.execPath, [cli, 'fixtures', 'list'], { cwd })).stdout,
  ).toContain('0 fixtures');
  expect(
    (await exec(process.execPath, [cli, 'fixtures', 'validate'], { cwd }))
      .stdout,
  ).toContain('0 fixtures validated');
});
it('fails visibly on invalid commands, fixtures and flags', async () => {
  const cwd = await temp();
  await exec(process.execPath, [cli, 'init'], { cwd });
  for (const args of [
    ['unknown'],
    ['fixtures', 'bad'],
    ['serve', '--port', 'bad'],
    ['serve', '--port'],
    ['serve', '--config', 'missing.json'],
  ])
    await expect(
      exec(process.execPath, [cli, ...args], { cwd }),
    ).rejects.toMatchObject({ code: 1 });
  await writeFile(join(cwd, 'fixtures', 'bad.json'), '{}');
  await expect(
    exec(process.execPath, [cli, 'fixtures', 'validate'], { cwd }),
  ).rejects.toMatchObject({ code: 1 });
});
it('serves an OpenAI-compatible response from CLI configuration', async () => {
  const cwd = await temp();
  await exec(process.execPath, [cli, 'init'], { cwd });
  const child = spawn(process.execPath, [cli, 'serve', '--port', '0'], {
    cwd,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  try {
    const url = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error('CLI did not start')),
        5000,
      );
      child.stdout.on('data', (data: Buffer) => {
        const match = data.toString().match(/http:\/\/127\.0\.0\.1:\d+\/v1/);
        if (match) {
          clearTimeout(timer);
          resolve(match[0]);
        }
      });
      child.once('error', (error) => {
        clearTimeout(timer);
        reject(error);
      });
      child.once('exit', (code) => {
        clearTimeout(timer);
        reject(new Error(`CLI exited early: ${code}`));
      });
    });
    const response = await fetch(`${url}/chat/completions`, {
      method: 'POST',
      body: '{}',
    });
    expect((await response.json()).choices[0].message.content).toBe(
      'Hello from MockMind!',
    );
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      const exit = once(child, 'exit');
      child.kill();
      await exit;
    }
  }
});
