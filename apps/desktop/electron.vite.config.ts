import { resolve } from 'node:path';
import { defineConfig } from 'electron-vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const internal = ['@null/core', '@null/protocol', '@null/state', '@null/scene', '@null/crypto', '@null/relay'];

export default defineConfig({
  main: {
    build: {
      externalizeDeps: { exclude: internal },
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/main/index.ts'),
          'core-host': resolve(__dirname, 'src/main/core-host.ts'),
          'null-mcp': resolve(__dirname, '../../packages/core/src/bin/null-mcp.ts'),
        },
      },
    },
  },
  preload: {
    build: {
      externalizeDeps: { exclude: internal },
      rollupOptions: { input: { index: resolve(__dirname, 'src/preload/index.ts') }, output: { format: 'cjs', entryFileNames: '[name].cjs' } },
    },
  },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    plugins: [react(), tailwindcss()],
    build: { rollupOptions: { input: resolve(__dirname, 'src/renderer/index.html') } },
  },
});
