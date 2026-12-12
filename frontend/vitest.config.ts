import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import path from 'path'

// Standalone on purpose: the dev server's proxy, headers and Tailwind plugin
// in vite.config.ts are irrelevant to tests.
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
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
