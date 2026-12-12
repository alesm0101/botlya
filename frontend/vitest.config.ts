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
      exclude: ['src/components/ui/**', 'src/test/**', 'src/**/*.test.{ts,tsx}'],
    },
  },
})
