// Builds the S5 Custom UI spike into static/spike-ui/build, the manifest resource path.
// base './' because Custom UI assets must use relative paths
// (https://developer.atlassian.com/platform/forge/extend-ui-with-custom-options/).
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  base: './',
  plugins: [react()],
  build: { outDir: 'build', emptyOutDir: true, reportCompressedSize: true },
});
