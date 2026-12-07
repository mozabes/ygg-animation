import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { copyFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const lib = path.resolve(here, '../src');

// GitHub Pages has no server-side routing: a deep link gets 404.html, so make that the app too.
const spaFallback = (): Plugin => ({
  name: 'spa-fallback',
  apply: 'build',
  closeBundle() {
    copyFileSync(path.resolve(here, 'dist/index.html'), path.resolve(here, 'dist/404.html'));
  },
});

export default defineConfig({
  // https://mozabes.github.io/ygg-animation/ (set SITE_BASE=/ for a root deploy)
  base: process.env.SITE_BASE ?? '/ygg-animation/',
  plugins: [react(), spaFallback()],
  resolve: {
    alias: [
      // The site uses the library's own source, so every demo is the real player.
      { find: /^ygg-animation\/react$/, replacement: path.join(lib, 'react.ts') },
      { find: /^ygg-animation$/, replacement: path.join(lib, 'index.ts') },
      // One React, whichever folder imports it.
      { find: /^react$/, replacement: path.resolve(here, 'node_modules/react') },
      { find: /^react-dom$/, replacement: path.resolve(here, 'node_modules/react-dom') },
      { find: /^react-dom\/(.*)$/, replacement: path.resolve(here, 'node_modules/react-dom/$1') },
      { find: /^react\/(.*)$/, replacement: path.resolve(here, 'node_modules/react/$1') },
    ],
  },
  server: { fs: { allow: ['..'] } },
  build: { sourcemap: true, chunkSizeWarningLimit: 900 },
});
