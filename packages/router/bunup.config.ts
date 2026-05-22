import { defineConfig } from 'bunup';

export default defineConfig({
  entry: ['index.ts'],
  format: ['esm'],
  target: 'bun',
  dts: true,
  minify: true,
  sourcemap: 'linked',
  clean: true,
});
