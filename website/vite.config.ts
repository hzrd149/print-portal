import path from 'node:path';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import babel from '@rolldown/plugin-babel';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import tailwindcss from '@tailwindcss/vite';

// WEB_BASE sets the public path, e.g. /napplet-print-portal/ on GitHub Pages.
const raw = process.env.WEB_BASE || '/';
const base = raw.endsWith('/') ? raw : `${raw}/`;

/** What "Share → Print Portal" accepts: the formats the print server can take. */
const SHARE_ACCEPT = [
  'application/pdf',
  'image/*',
  'application/postscript',
  'text/plain',
  '.pdf',
  '.jpg',
  '.jpeg',
  '.png',
  '.gif',
  '.tif',
  '.tiff',
  '.ps',
  '.txt',
];

export default defineConfig({
  base,
  plugins: [
    react(),
    babel({ presets: [reactCompilerPreset()] }),
    tailwindcss(),
    // An installable app with an offline shell and a share target; src/sw.ts is the worker.
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'autoUpdate',
      injectRegister: 'script-defer',
      includeAssets: ['icon-256.png', 'apple-touch-icon.png'],
      injectManifest: {
        globPatterns: ['**/*.{js,mjs,css,html,png,svg,webmanifest}', '**/*latin*.woff2'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
      },
      manifest: {
        id: `${base}app`,
        name: 'Print Portal',
        short_name: 'Print Portal',
        description: 'Send documents to your own printer over Nostr, end-to-end encrypted, with no open ports.',
        start_url: `${base}app`,
        scope: base,
        display: 'standalone',
        orientation: 'any',
        theme_color: '#f7f1e6',
        background_color: '#f7f1e6',
        categories: ['productivity', 'utilities'],
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-256.png', sizes: '256x256', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        shortcuts: [
          { name: 'Print', url: `${base}app`, icons: [{ src: 'icon-192.png', sizes: '192x192' }] },
          { name: 'Jobs', url: `${base}app/jobs`, icons: [{ src: 'icon-192.png', sizes: '192x192' }] },
        ],
        share_target: {
          action: `${base}app/share`,
          method: 'POST',
          enctype: 'multipart/form-data',
          params: { title: 'title', text: 'text', url: 'url', files: [{ name: 'files', accept: SHARE_ACCEPT }] },
        },
      },
      devOptions: { enabled: false },
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  server: {
    port: Number(process.env.VITE_PORT) || 5190,
  },
  build: {
    rolldownOptions: {
      output: {
        // Split the first load into long-lived vendor chunks, so a deploy that
        // only changes our code keeps them cached. `$initial` captures only
        // modules the entry loads anyway; route pages and lazily imported
        // libraries stay in their own on-demand chunks (see src/routes.tsx).
        codeSplitting: {
          groups: [
            {
              name: 'react',
              test: /node_modules[\\/](react|react-dom|scheduler|react-router)[\\/]/,
              tags: ['$initial'],
            },
            {
              name: 'ui',
              test: /node_modules[\\/](@base-ui|@floating-ui|tailwind-merge|sonner|cmdk)[\\/]/,
              tags: ['$initial'],
            },
            { name: 'cvm', test: /node_modules[\\/](zod|@contextvm|@modelcontextprotocol)[\\/]/, tags: ['$initial'] },
            { name: 'crypto', test: /node_modules[\\/](nostr-tools|@noble|@scure)[\\/]/, tags: ['$initial'] },
            { name: 'nostr', test: /node_modules[\\/](applesauce-[a-z]+|rxjs|@tanstack)[\\/]/, tags: ['$initial'] },
          ],
        },
      },
    },
  },
});
