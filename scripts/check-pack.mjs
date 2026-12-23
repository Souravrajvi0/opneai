import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { resolve, join } from 'node:path';
const root = resolve(import.meta.dirname, '..');
await mkdir(join(root, '.opneai-tmp'), { recursive: true });
const temp = await mkdtemp(join(root, '.opneai-tmp', 'pack-'));
const manager = process.env.npm_execpath;
if (!manager || !manager.includes('pnpm'))
  throw new Error('Run this check with pnpm check:pack');
const run = (command, args, cwd = root) =>
  execFileSync(command, args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
try {
  const [packed] = JSON.parse(
    run(process.execPath, [
      manager,
      'exec',
      'npm',
      'pack',
      '--json',
      '--ignore-scripts',
      '--pack-destination',
      temp,
    ]),
  );
  for (const entry of packed.files)
    if (
      !/^(dist\/|package.json$|README.md$|LICENSE$|SECURITY.md$|CHANGELOG.md$)/.test(
        entry.path,
      )
    )
      throw new Error(`Unexpected package file: ${entry.path}`);
  const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  if (
    Object.keys(pkg.scripts).some((k) =>
      /^(preinstall|install|postinstall|prepare)$/.test(k),
    )
  )
    throw new Error('Install-time scripts are forbidden');
  await writeFile(
    join(temp, 'package.json'),
    '{"private":true,"type":"module"}\n',
  );
  run(
    process.execPath,
    [
      manager,
      'add',
      '--offline',
      '--ignore-scripts',
      '--config.confirmModulesPurge=false',
      join(temp, packed.filename),
    ],
    temp,
  );
  for (const format of ['esm', 'cjs']) {
    const source = `${format === 'esm' ? `import { createOpneai } from '${pkg.name}';` : `const { createOpneai } = require('${pkg.name}');`}\n(async () => { const opneai = createOpneai(); opneai.fallback('tarball works'); try { const r = await opneai.fetch('https://api.openai.com/v1/chat/completions', { method: 'POST', body: '{}' }); const value = await r.json(); if (value.choices[0].message.content !== 'tarball works') throw new Error('Bad tarball response'); } finally { opneai.stop(); } })().catch(e => { console.error(e); process.exitCode = 1; });\n`;
    const path = join(temp, `smoke.${format === 'esm' ? 'mjs' : 'cjs'}`);
    await writeFile(path, source);
    run(process.execPath, [path], temp);
  }
  const cli = join(
    temp,
    'node_modules',
    ...pkg.name.split('/'),
    'dist',
    'cli',
    'index.js',
  );
  const doctor = run(process.execPath, [cli, 'doctor'], temp);
  if (!doctor.includes('offline transport OK'))
    throw new Error('Installed CLI failed');
  run(process.execPath, [cli, 'init'], temp);
  run(process.execPath, ['--test', join(temp, 'opneai.test.mjs')], temp);
  console.log(
    JSON.stringify(
      {
        name: pkg.name,
        version: pkg.version,
        files: packed.files.length,
        tarballBytes: packed.size,
        unpackedBytes: packed.unpackedSize,
        integrity: packed.integrity,
        esm: 'passed',
        commonjs: 'passed',
        cli: 'passed',
        install: 'offline, scripts disabled',
      },
      null,
      2,
    ),
  );
} finally {
  await rm(temp, { recursive: true, force: true });
}
