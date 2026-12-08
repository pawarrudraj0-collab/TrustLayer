import { defineConfig } from 'vite';

export default defineConfig({
  envDir: '../..',
  envPrefix: ['VITE_', 'NEXT_PUBLIC_'],
  server: {
    port: 3000,
    strictPort: true,
  },
  build: {
    outDir: 'dist-web',
    emptyOutDir: true,
  },
});
