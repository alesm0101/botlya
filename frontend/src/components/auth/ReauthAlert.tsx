import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { AlertTriangle } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { useAuthStore } from '@/stores/auth'

/** Shown when the backend answers `reauth_required` (an account without a
 *  password whose last login is too old): explains it and offers the way
 *  out — log out, then log in again. */
export function ReauthAlert() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const logout = useAuthStore((s) => s.logout)

  const handleLogout = async () => {
    await logout()
    void navigate('/login')
  }

  return (
    <Alert variant="destructive" className="cmp-reauth-alert">
      <AlertTriangle className="h-4 w-4" />
      <AlertDescription className="flex flex-col items-start gap-2">
        {t('errors.reauthRequired')}
        <Button type="button" variant="outline" size="sm" onClick={() => void handleLogout()}>
          {t('profile.emailChange.logoutToReauth')}
        </Button>
      </AlertDescription>
    </Alert>
  )
}
