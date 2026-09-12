import { defineConfig } from 'tsup'

export default defineConfig([
  {
    entry: { index: 'src/index.ts' },
    format: ['esm', 'cjs'],
    dts: true,
    clean: true,
    sourcemap: true,
  },
  {
    entry: { 'service-worker': 'src/service-worker/index.ts' },
    outDir: 'dist',
    format: ['esm', 'cjs'],
    dts: true,
    sourcemap: true,
    clean: false,
  },
  {
    entry: {
      'pushary': 'src/browser/client.ts',
      'pushary-sw': 'src/browser/service-worker.ts',
    },
    outDir: 'dist/browser',
    format: ['iife'],
    globalName: 'Pushary',
    minify: true,
    sourcemap: true,
    clean: false,
  },
])
