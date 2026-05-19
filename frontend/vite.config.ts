import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    // Interim clickjacking defense for the SPA shell. Browsers ignore
    // CSP `frame-ancestors` when set via <meta>, so the SPA's /login
    // (credentials + TOTP entry) would otherwise be iframe-embeddable.
    // Cloudflare task 86c9vwgbh moves this to an HTTP response header
    // via Transform Rules (and adds `frame-ancestors 'none'` proper).
    headers: {
      'X-Frame-Options': 'DENY',
    },
    proxy: {
      '/api': {
        // Vite runs inside the `frontend` Docker container, so it must reach
        // Django via the compose service name. `changeOrigin: false` preserves
        // the browser's `Host: localhost:5173`, which is in ALLOWED_HOSTS.
        target: 'http://backend:8000',
        changeOrigin: false,
      },
      '/media': {
        // Django serves uploaded files at MEDIA_URL in DEBUG; without this
        // proxy the SPA shell would 404-replace image previews in dev.
        target: 'http://backend:8000',
        changeOrigin: false,
      },
    },
  },
})
