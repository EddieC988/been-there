import { defineConfig } from 'vite';

// BASE_PATH is set by the GitHub Pages workflow (the site lives at /<repo-name>/).
// The desktop app and local development use '/'.
export default defineConfig({
  base: process.env.BASE_PATH || '/',
  clearScreen: false,
  server: { port: 5173, strictPort: true },
  envPrefix: ['VITE_', 'TAURI_ENV_'],
  build: { target: ['es2021', 'safari15'], outDir: 'dist', chunkSizeWarningLimit: 900 },
});
