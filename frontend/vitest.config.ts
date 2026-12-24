import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { alias } from './vite.config'

// Separate from vite.config.ts on purpose: the dev server's proxy, headers and
// Tailwind plugin are irrelevant to tests. Only the import alias is shared.
export default defineConfig({
  plugins: [react()],
  resolve: { alias },
  test: {
    environment: 'jsdom',
    setupFiles: ['src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      // shadcn-generated primitives and test helpers are not ours to cover.
      exclude: ['src/shared/ui/**', 'src/test/**', 'src/**/*.test.{ts,tsx}'],
      // A floor, not a goal: just under the measured coverage, so it can't
      // drop unnoticed. Raise it when a PR adds tests. The files deciding
      // what each role may do, and how API errors reach the user, keep a
      // higher bar of their own.
      thresholds: {
        statements: 37,
        branches: 32,
        functions: 35,
        lines: 39,
        'src/shared/lib/permissions.ts': { statements: 90, branches: 90, functions: 100, lines: 100 },
        'src/shared/api/client.ts': { statements: 85, branches: 80, functions: 100, lines: 85 },
      },
    },
  },
})
