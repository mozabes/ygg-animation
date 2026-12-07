/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import path from 'path';
import { fileURLToPath } from 'node:url';

const dirname = typeof __dirname !== 'undefined' ? __dirname : path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [],
  // `npm run dev` serves the comparison harness (index.html + harness/).
  server: { port: 5186, strictPort: true },
  build: {
    lib: {
      entry: {
        index: path.resolve(dirname, 'src/index.ts'),
        react: path.resolve(dirname, 'src/react.ts'),
        element: path.resolve(dirname, 'src/element.ts'),
      },
      formats: ['es'],
    },
    sourcemap: true,
    minify: true,
    rollupOptions: {
      external: ['flatbuffers', 'react', 'react-dom', 'react/jsx-runtime'],
    },
  },
  test: {
    environment: 'node',
  },
});
