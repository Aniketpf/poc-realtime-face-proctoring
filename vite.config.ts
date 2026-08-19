import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    port: 5173,
    // getUserMedia requires a "secure context"; localhost is exempt from needing HTTPS.
    host: 'localhost',
  },
});
