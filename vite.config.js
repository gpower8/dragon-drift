import { defineConfig } from 'vite';
// Served from https://gpower8.github.io/dragon-drift/ on GitHub Pages
export default defineConfig({
  base: process.env.VITE_BASE || '/dragon-drift/',
  build: { target: 'es2020', chunkSizeWarningLimit: 1500 },
});
