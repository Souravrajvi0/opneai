import { readFile, writeFile, readdir } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { execFileSync } from 'node:child_process';
const name = process.argv[2];
if (
  !name ||
  !/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/.test(name) ||
  name.length > 214
)
  throw new Error('Usage: pnpm rename <npm-package-name>');
const root = resolve(import.meta.dirname, '..');
const manager = process.env.npm_execpath;
if (!manager || !manager.includes('pnpm'))
  throw new Error('Run this command with pnpm rename <name>');
const file = join(root, 'package.json');
const pkg = JSON.parse(await readFile(file, 'utf8'));
const previous = pkg.name;
pkg.name = name;
await writeFile(file, JSON.stringify(pkg, null, 2) + '\n');
async function update(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (
      ['node_modules', 'dist', 'coverage', '.git', '.mockmind-tmp'].includes(
        entry.name,
      )
    )
      continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) await update(path);
    else if (
      /\.(md|ts|mjs|yml)$/.test(entry.name) &&
      path !== import.meta.filename
    ) {
      const text = await readFile(path, 'utf8');
      if (text.includes(previous))
        await writeFile(path, text.replaceAll(previous, name));
    }
  }
}
await update(root);
execFileSync(
  process.execPath,
  [manager, 'install', '--lockfile-only', '--ignore-scripts', '--offline'],
  { cwd: root, stdio: 'inherit' },
);
console.log(
  `Package identity changed from ${previous} to ${name}. Rebuild before packing. Check npm name availability before publication.`,
);
