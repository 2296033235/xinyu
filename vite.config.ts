import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({
  plugins: [react()],
  server: {
    headers: { 'Content-Security-Policy': "connect-src 'self' blob: ws://127.0.0.1:* ws://localhost:*" },
    host: '127.0.0.1',
    proxy: { '/api': { target: 'http://127.0.0.1:4277', changeOrigin: false } },
  },
  build: { chunkSizeWarningLimit: 850 },
})
