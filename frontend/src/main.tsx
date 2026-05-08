import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './i18n'
import './index.css'
import { TooltipProvider } from '@/components/ui/tooltip'
import { Toaster } from '@/components/ui/sonner'
import { applyTheme } from '@/lib/theme'
import { AppRouter } from './router'

// Apply the cached theme synchronously before React mounts so the page
// doesn't flash with the wrong color scheme. The auth store re-applies
// from `user.theme` once the /me request completes (server is the source
// of truth on login).
applyTheme((localStorage.getItem('theme') as 'system' | 'light' | 'dark' | null) ?? 'system')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <TooltipProvider>
      <AppRouter />
      <Toaster position="top-center" richColors closeButton />
    </TooltipProvider>
  </StrictMode>,
)
