import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router'
import { Loader2, ShieldCheck, XCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { RecoveryCodesPanel } from '@/components/profile/RecoveryCodesPanel'
import { localizedErrorOr } from '@/lib/api'
import { activateTwoFactor } from '@/lib/twoFactor'

type Status =
  | { kind: 'loading' }
  | { kind: 'success'; codes: string[] }
  | { kind: 'error'; message: string }

/** Read the token from the URL fragment once and drop it from the address
 *  bar (fragments never reach server logs; history shouldn't keep it). */
function takeTokenFromHash(): string | null {
  const token = new URLSearchParams(window.location.hash.slice(1)).get('token')
  if (token) window.history.replaceState(null, '', window.location.pathname + window.location.search)
  return token
}

/**
 * Landing page of the email sent when a staff / superuser sets up their
 * first authenticator (`/2fa/activate#token=…`). Activating shows the
 * recovery codes; the user then logs in with password + code.
 */
export function ActivateTwoFactorPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [token] = useState(takeTokenFromHash)
  const [status, setStatus] = useState<Status>(() =>
    token
      ? { kind: 'loading' }
      : { kind: 'error', message: t('activate2fa.invalid', { defaultValue: 'This activation link is invalid, expired or already used.' }) },
  )
  const [acknowledged, setAcknowledged] = useState(false)
  // The link works once: StrictMode's double effect must reuse one request.
  const request = useRef<ReturnType<typeof activateTwoFactor> | null>(null)

  useEffect(() => {
    if (!token) return
    let cancelled = false
    request.current ??= activateTwoFactor(token)
    request.current
      .then((res) => { if (!cancelled) setStatus({ kind: 'success', codes: res.recovery_codes }) })
      .catch((err: unknown) => {
        if (!cancelled) {
          setStatus({
            kind: 'error',
            message: localizedErrorOr(err, t('activate2fa.invalid', { defaultValue: 'This activation link is invalid, expired or already used.' })),
          })
        }
      })
    return () => { cancelled = true }
  }, [token, t])

  return (
    <div className="cmp-activate-two-factor-page flex min-h-screen items-center justify-center bg-background px-4">
      <Card className="w-full max-w-md gap-4 p-8">
        {status.kind === 'loading' && (
          <div className="flex flex-col items-center gap-3 text-center">
            <Loader2 className="h-10 w-10 animate-spin text-muted-foreground" />
            <p className="text-sm text-muted-foreground">{t('activate2fa.loading', { defaultValue: 'Activating…' })}</p>
          </div>
        )}
        {status.kind === 'success' && (
          <>
            <div className="flex flex-col items-center gap-2 text-center">
              <ShieldCheck className="h-10 w-10 text-emerald-500" />
              <h1 className="text-xl font-semibold text-foreground">
                {t('activate2fa.successTitle', { defaultValue: 'Two-factor authentication is on' })}
              </h1>
            </div>
            <RecoveryCodesPanel codes={status.codes} />
            <div className="flex items-center gap-2">
              <Checkbox id="activate-ack" checked={acknowledged} onCheckedChange={(v) => setAcknowledged(v === true)} />
              <Label htmlFor="activate-ack" className="text-sm font-normal">
                {t('profile.twoFactor.acknowledgement', { defaultValue: 'I saved my recovery codes' })}
              </Label>
            </div>
            <Button disabled={!acknowledged} onClick={() => navigate('/login')}>
              {t('activate2fa.goLogin', { defaultValue: 'Log in' })}
            </Button>
          </>
        )}
        {status.kind === 'error' && (
          <div className="flex flex-col items-center gap-3 text-center">
            <XCircle className="h-10 w-10 text-destructive" />
            <h1 className="text-xl font-semibold text-foreground">
              {t('activate2fa.errorTitle', { defaultValue: 'Could not activate' })}
            </h1>
            <p className="text-sm text-muted-foreground">{status.message}</p>
            <Link to="/login" className="text-sm font-medium text-indigo-600 hover:underline">
              {t('activate2fa.goLogin', { defaultValue: 'Log in' })}
            </Link>
          </div>
        )}
      </Card>
    </div>
  )
}
