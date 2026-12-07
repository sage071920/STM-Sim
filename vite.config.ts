import { defineConfig } from 'vite';

// The UI is built into web/dist and served by the simulator server (npm start).
// `npm run dev:web` runs the UI with hot reload against a server started with `npm run serve`.
export default defineConfig({
  root: 'web',
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    assetsInlineLimit: 0,
  },
  server: {
    port: 5173,
    strictPort: true,
  },
});
