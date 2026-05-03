import { useTranslation } from 'react-i18next'
import { Eye } from 'lucide-react'
import { useAuthStore } from '@/stores/auth'

/**
 * Persistent destructive-tinted strip rendered above everything when the
 * active session is impersonating another user via django-hijack. The
 * "Stop impersonating" button POSTs to /hijack/release/ — django-hijack
 * handles the session swap and 302s back to settings.HIJACK_LOGOUT_REDIRECT_URL
 * (Django admin user list).
 */
export function HijackBanner() {
  const { t } = useTranslation()
  const user = useAuthStore((s) => s.user)
  if (!user?.is_hijacked) return null

  const backendOrigin = import.meta.env.VITE_BACKEND_URL || ''
  const releaseUrl = `${backendOrigin}/hijack/release/`
  const csrfToken = readCookie('csrftoken')

  return (
    <div
      role="alert"
      aria-live="assertive"
      className="flex items-center gap-3 border-b border-destructive/40 bg-destructive/15 px-4 py-2 text-destructive-foreground dark:text-red-100"
    >
      <Eye className="h-4 w-4 shrink-0 text-destructive dark:text-red-200" aria-hidden />
      <p className="flex-1 text-xs leading-snug text-destructive dark:text-red-200">
        <span className="font-semibold">
          {t('hijackBanner.title', { defaultValue: 'You are impersonating' })}
        </span>{' '}
        <span className="font-mono">{user.email}</span>
        {user.hijacker_email && (
          <>
            {' · '}
            <span className="text-destructive/80 dark:text-red-200/80">
              {t('hijackBanner.from', {
                email: user.hijacker_email,
                defaultValue: 'as {{email}}',
              })}
            </span>
          </>
        )}
      </p>
      {/* No `next` field — django-hijack would treat the SPA's relative
          pathname (e.g. `/pages`) as a path on the *backend* origin
          (localhost:8000) and redirect there, not into the SPA. Letting
          `HIJACK_LOGOUT_REDIRECT_URL` take over (settings.py points it at
          /admin/accounts/user/) lands the staff back where they started
          the hijack. */}
      <form action={releaseUrl} method="post" className="shrink-0">
        <input type="hidden" name="csrfmiddlewaretoken" value={csrfToken ?? ''} />
        <button
          type="submit"
          className="rounded-md border border-destructive/50 bg-destructive/20 px-3 py-1 text-xs font-medium text-destructive hover:bg-destructive/30 dark:text-red-100"
        >
          {t('hijackBanner.release', { defaultValue: 'Stop impersonating' })}
        </button>
      </form>
    </div>
  )
}

function readCookie(name: string): string | null {
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`))
  return match ? decodeURIComponent(match[1]) : null
}
