import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * JioSync client dev server.
 * - React + Tailwind v4 (via @tailwindcss/vite, no tailwind.config.js needed)
 * - /api is proxied to the Express server so cookies/fetch stay same-origin in dev
 */
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5174,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://localhost:8081',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
    target: 'es2022',
  },
  resolve: {
    alias: {
      '@shared': '/shared',
      '@': '/src',
    },
  },
});