import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import babel from '@rolldown/plugin-babel';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';
import { nip5aManifest } from '@napplet/vite-plugin';
import { codeSplittingOption } from '../website/vite-code-splitting.ts';
import { domains, OPTIONAL_NAPS, REQUIRED_NAPS } from './src/naps.js';

export default defineConfig({
  server: { cors: { origin: '*' } },
  resolve: {
    // `@/…` is the website's src/: letter-forge imports its shadcn components
    // (Base UI) directly, and their own `@/…` imports resolve the same way.
    alias: { '@': fileURLToPath(new URL('../website/src', import.meta.url)) },
    dedupe: ['react', 'react-dom'],
  },
  build: {
    // Vite's module-preload polyfill calls `fetch`; one inlined entry needs no preload graph.
    modulePreload: { polyfill: false },
    // Fonts are inlined as data URLs (the shell CSP allows `font-src data:` only).
    assetsInlineLimit: () => true,
  },
  plugins: [
    tailwindcss(),
    react(),
    babel({ presets: [reactCompilerPreset()] }),
    codeSplittingOption(),
    nip5aManifest({
      nappletType: 'letter-forge',
      title: 'Letter Forge',
      description: 'Write and design self-folding letters, then print them',
      requires: domains(REQUIRED_NAPS),
      optional: domains(OPTIONAL_NAPS),
      icon: { data: readFileSync(new URL('./assets/icon-256.png', import.meta.url)), mimeType: 'image/png' },
      artifactMode: 'single-file',
    }),
  ],
});
