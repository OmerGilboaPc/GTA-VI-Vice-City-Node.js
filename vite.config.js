import { defineConfig } from 'vite';

// base './' keeps every asset path relative, so the build works on GitHub Pages
// under https://<user>.github.io/<repo>/ as well as on a local preview server.
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 4000,
    sourcemap: false,
  },
  worker: { format: 'es' },
  test: { environment: 'node', include: ['tests/**/*.test.js'] },
});
