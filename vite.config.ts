import { defineConfig } from 'vite';

export default defineConfig({
  // Relative asset paths, so the build works at a sub-path (GitHub Pages: /clawmates/).
  base: './',
  server: { port: 5190, strictPort: false, host: true },
  build: { target: 'es2022', chunkSizeWarningLimit: 4000 },
});
