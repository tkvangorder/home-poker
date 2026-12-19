import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

const server = process.env.POKER_SERVER ?? 'http://localhost:8080'

// The poker server serves its API and game sockets under these prefixes. In development
// Vite forwards them, so the client uses the same relative URLs it would if the server
// served it.
const api = ['/auth', '/users', '/cash-games', '/files'].reduce<Record<string, object>>(
  (proxy, path) => ({ ...proxy, [path]: { target: server, changeOrigin: true } }),
  {}
)

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      ...api,
      '/ws': {
        target: server,
        ws: true,
        changeOrigin: true,
        // The server refuses game sockets opened from another site. Rewriting Origin to
        // the server's own makes the proxied socket same-origin as far as it can tell.
        rewriteWsOrigin: true,
      },
    },
  },
  build: {
    // three.js alone is most of the bundle.
    chunkSizeWarningLimit: 1200,
  },
  test: {
    environment: 'node',
  },
})
