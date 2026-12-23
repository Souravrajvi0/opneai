import { build, defineConfig } from 'tsup';
export default defineConfig({
  entry: ['src/index.ts', 'src/testing.ts'],
  format: ['esm', 'cjs'],
  dts: true,
  clean: true,
  sourcemap: true,
  target: 'node20',
  splitting: false,
  async onSuccess() {
    await build({
      config: false,
      entry: { 'cli/index': 'src/cli/index.ts' },
      format: ['esm'],
      sourcemap: true,
      target: 'node20',
      splitting: false,
    });
  },
});
