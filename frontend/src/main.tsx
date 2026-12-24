import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@/shared/i18n'
import '@/index.css'
import { TooltipProvider } from '@/shared/ui/tooltip'
import { Toaster } from '@/shared/ui/custom/sonner'
import { applyTheme } from '@/shared/lib/theme'
import { AppRouter } from '@/app/router'

// Apply the cached theme synchronously before React mounts so reloads
// don't flash with the wrong color scheme. If the cache is empty (first
// visit, never logged in) we default to LIGHT. The auth store then
// re-applies from `user.theme` once /me resolves — server is the source
// of truth on login, but localStorage carries the user's last explicit
// choice across logout / login transitions in the same browser.
const cached = localStorage.getItem('theme') as 'system' | 'light' | 'dark' | null
applyTheme(cached ?? 'light')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <TooltipProvider>
      <AppRouter />
      <Toaster position="top-center" richColors closeButton />
    </TooltipProvider>
  </StrictMode>,
)
