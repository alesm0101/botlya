import { useTranslation } from 'react-i18next'
import { ShieldAlert } from 'lucide-react'
import { isPlatformStaff } from '@/shared/lib/permissions'
import { useAuthStore } from '@/shared/stores/auth'

/**
 * Persistent amber strip shown at the very top of the dashboard layout when
 * the active session is a Django staff user. Staff get god-mode in the SPA
 * (canEdit/canDelete/canManageWorkspace all bypass), so the banner makes the
 * elevated session visible at all times — every change is attributed to the
 * staff user, not impersonated as a tenant member.
 */
export function StaffBanner() {
  const { t } = useTranslation()
  const user = useAuthStore((s) => s.user)
  if (!isPlatformStaff(user)) return null
  // Hide when impersonating: HijackBanner takes over with the more urgent
  // "you're acting as someone else" framing, no need to stack two strips.
  if (user?.is_hijacked) return null

  return (
    <div
      role="status"
      aria-live="polite"
      className="cmp-staff-banner flex items-center gap-2 border-b border-amber-500/40 bg-amber-500/15 px-4 py-2 text-amber-900 dark:text-amber-200"
    >
      <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden />
      <p className="text-xs leading-snug">
        <span className="font-semibold">
          {t('staffBanner.title', { defaultValue: 'Platform staff session' })}
        </span>{' '}
        <span className="text-amber-800/90 dark:text-amber-200/90">
          {t('staffBanner.body', {
            defaultValue:
              'Every change is attributed to your account. Use this only for quick fixes; impersonation will land in a follow-up.',
          })}
        </span>
      </p>
    </div>
  )
}
