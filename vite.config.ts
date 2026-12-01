import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  // Set VITE_BASE=/repo-name/ when hosting from a subfolder (GitHub Pages). Defaults to the root.
  base: process.env.VITE_BASE || '/',
  plugins: [react()],
  server: {
    port: 5173,
    // In development, /api goes to a local Worker (npx wrangler dev). Override with VITE_DEV_API.
    proxy: { '/api': { target: process.env.VITE_DEV_API || 'http://localhost:8787', changeOrigin: false } },
  },
  preview: { port: 4317 },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            // React and React Router in their own file: it rarely changes, so browsers keep it
            // cached across site updates, and the app's own entry file stays small.
            { name: 'vendor', test: /[\\/]node_modules[\\/]/ },
            // The catalog (people, quotes, organizations) changes with research updates, not with UI changes.
            { name: 'catalog', test: /[\\/]src[\\/]data[\\/]/ },
          ],
        },
      },
    },
  },
});
