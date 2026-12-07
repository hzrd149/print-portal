import path from 'node:path';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import babel from '@rolldown/plugin-babel';
import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';

// WEB_BASE sets the public path, e.g. /napplet-print-portal/ on GitHub Pages.
const base = process.env.WEB_BASE || '/';

export default defineConfig({
  base: base.endsWith('/') ? base : `${base}/`,
  plugins: [react(), babel({ presets: [reactCompilerPreset()] }), tailwindcss()],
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
