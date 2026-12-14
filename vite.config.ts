import { defineConfig } from 'vite';

// The game talks to /api only; in development that is the market server (server/server.ts).
export default defineConfig({
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: { '/api': `http://127.0.0.1:${process.env.MARKET_PORT ?? 5180}` },
  },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
});
