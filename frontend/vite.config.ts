import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'

/** Normalize to Vite's expected form: leading and trailing slash ("/", "/app/"). */
function normalizeBase(value: string | undefined): string {
  const trimmed = (value ?? '').trim().replace(/^\/+|\/+$/g, '')
  return trimmed ? `/${trimmed}/` : '/'
}

/** Import aliases, shared with vitest.config.ts. */
export const alias = {
  '@': path.resolve(__dirname, './src'),
}

export default defineConfig(({ mode }) => ({
  // Path prefix the SPA is served under. Must match the path of the
  // backend's FRONTEND_URL (e.g. FRONTEND_URL=https://example.com/app ->
  // VITE_BASE_PATH=/app). The router reads it back via import.meta.env.BASE_URL.
  base: normalizeBase(loadEnv(mode, __dirname, '').VITE_BASE_PATH),
  plugins: [react(), tailwindcss()],
  resolve: { alias },
  // Interim clickjacking defense for the SPA shell. Browsers ignore
  // CSP `frame-ancestors` when set via <meta>, so the SPA's /login
  // (credentials + TOTP entry) would otherwise be iframe-embeddable.
  // Mirrored to BOTH `server` (pnpm dev) and `preview` (pnpm preview)
  // because `server.headers` does NOT apply to `vite preview` — that
  // uses its own `preview.headers` config. This Vite-side header
  // remains in place as long as `pnpm dev` / `pnpm preview` are part
  // of the local workflow; Cloudflare task 86c9vwgbh adds the proper
  // HTTP `Content-Security-Policy: frame-ancestors 'none'` on the
  // production response, which closes the gap for prod traffic but
  // does not replace this dev-time header.
  server: {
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
  preview: {
    headers: {
      'X-Frame-Options': 'DENY',
    },
  },
}))
