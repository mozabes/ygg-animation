import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const lib = path.resolve(here, '../src');

// GitHub Pages has no server-side routing, and a missing path answers 404. Give every route its own
// index.html (the same app shell) so each page answers 200, and keep 404.html for anything else.
const staticRoutes = (): Plugin => ({
  name: 'static-routes',
  apply: 'build',
  closeBundle() {
    const dist = path.resolve(here, 'dist');
    const shell = path.join(dist, 'index.html');
    const slugs = [...readFileSync(path.resolve(here, 'src/content/lessons.tsx'), 'utf8').matchAll(/slug: '([a-z0-9-]+)'/g)].map((m) => m[1]);
    const routes = ['learn', 'agents', 'agents/reference', 'roadmap', ...slugs.map((s) => `learn/${s}`)];
    for (const r of routes) {
      mkdirSync(path.join(dist, r), { recursive: true });
      copyFileSync(shell, path.join(dist, r, 'index.html'));
    }
    copyFileSync(shell, path.join(dist, '404.html'));
  },
});

export default defineConfig({
  // https://mozabes.github.io/ygg-animation/ (set SITE_BASE=/ for a root deploy)
  base: process.env.SITE_BASE ?? '/ygg-animation/',
  plugins: [react(), staticRoutes()],
  resolve: {
    alias: [
      // The site uses the library's own source, so every demo is the real player.
      { find: /^ygg-animation\/react$/, replacement: path.join(lib, 'react.ts') },
      { find: /^ygg-animation\/element$/, replacement: path.join(lib, 'element.ts') },
      { find: /^ygg-animation$/, replacement: path.join(lib, 'index.ts') },
      // One React, whichever folder imports it.
      { find: /^react$/, replacement: path.resolve(here, 'node_modules/react') },
      { find: /^react-dom$/, replacement: path.resolve(here, 'node_modules/react-dom') },
      { find: /^react-dom\/(.*)$/, replacement: path.resolve(here, 'node_modules/react-dom/$1') },
      { find: /^react\/(.*)$/, replacement: path.resolve(here, 'node_modules/react/$1') },
    ],
  },
  server: { fs: { allow: ['..', '../../ygg-ui'] } },
  build: { sourcemap: true, chunkSizeWarningLimit: 900 },
});
