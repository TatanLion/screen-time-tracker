import { defineConfig } from 'tsup';

export default defineConfig([
  // Entry point principal — vanilla JS / cualquier framework
  {
    entry: { index: 'src/index.ts' },
    outDir: 'dist',
    format: ['esm', 'cjs'],
    dts: true,
    sourcemap: true,
    clean: true,
    treeshake: true,
    external: ['react'],
  },
  // Entry point React
  {
    entry: { react: 'src/react.ts' },
    outDir: 'dist',
    format: ['esm', 'cjs'],
    dts: true,
    sourcemap: true,
    treeshake: true,
    external: ['react'],
  },
]);
