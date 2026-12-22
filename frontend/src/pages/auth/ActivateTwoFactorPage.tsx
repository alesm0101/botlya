import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router'
import { Loader2, ShieldAlert, ShieldCheck, XCircle } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { RecoveryCodesPanel } from '@/components/profile/RecoveryCodesPanel'
import { errorMessageKey, type ApiError } from '@/lib/api'
import { activateTwoFactor, previewTwoFactorActivation, type ActivationPreview } from '@/lib/twoFactor'
import { parseUserAgent } from '@/lib/userAgent'
import { useAuthStore } from '@/stores/auth'
import { LanguageSwitcher } from '@/components/auth/LanguageSwitcher'

type Status =
  | { kind: 'loading' }
  | { kind: 'confirm'; preview: ActivationPreview }
  | { kind: 'activating'; preview: ActivationPreview }
  | { kind: 'success'; codes: string[] }
  /** `messageKey` is translated at render time (follows a language switch). */
  | { kind: 'error'; messageKey: string; retry: (() => void) | null }

/** Read the token from the URL fragment once and drop it from the address
 *  bar (fragments never reach server logs; history shouldn't keep it). The
 *  router's own `history.state` is preserved. */
function takeTokenFromHash(): string | null {
  const token = new URLSearchParams(window.location.hash.slice(1)).get('token')
  if (token) window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
  return token
}

/** A response from the backend saying the link itself is bad (vs. a network
 *  error, a 5xx or an expired CSRF token, where retrying with the same token
 *  makes sense). */
function isLinkError(err: unknown): boolean {
  const e = err as ApiError | null
  const status = e?.status
  if (errorMessageKey(err) === 'errors.csrfFailed') return false
  return status !== undefined && status >= 400 && status < 500
}

/**
 * Landing page of the email sent when a staff / superuser sets up their
 * first authenticator (`/2fa/activate#token=…`). Loading the page only
 * validates the link and shows where the setup came from; activation needs
 * an explicit click (mail scanners open links), then shows the recovery
 * codes.
 */
export function ActivateTwoFactorPage() {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const loggedIn = useAuthStore((s) => s.user !== null)
  const fetchUser = useAuthStore((s) => s.fetchUser)
  const [token] = useState(takeTokenFromHash)
  const [status, setStatus] = useState<Status>(() =>
    token ? { kind: 'loading' } : { kind: 'error', messageKey: 'activate2fa.invalid', retry: null },
  )

  // Opened from the email in a fresh tab: learn whether there's a session
  // (decides "Go to your profile" vs "Log in").
  useEffect(() => { void fetchUser() }, [fetchUser])
  const [acknowledged, setAcknowledged] = useState(false)
  const [attempt, setAttempt] = useState(0)
  // StrictMode runs effects twice: one preview request per attempt.
  const previewRequest = useRef<{ attempt: number; promise: Promise<ActivationPreview> } | null>(null)

  const failure = (err: unknown, retry: () => void): Status => (
    isLinkError(err)
      ? { kind: 'error', messageKey: errorMessageKey(err) ?? 'activate2fa.invalid', retry: null }
      : { kind: 'error', messageKey: 'errors.generic', retry }
  )

  useEffect(() => {
    if (!token) return
    let cancelled = false
    if (previewRequest.current?.attempt !== attempt) {
      previewRequest.current = { attempt, promise: previewTwoFactorActivation(token) }
    }
    previewRequest.current.promise
      .then((preview) => { if (!cancelled) setStatus({ kind: 'confirm', preview }) })
      .catch((err: unknown) => {
        if (!cancelled) setStatus(failure(err, () => { setStatus({ kind: 'loading' }); setAttempt((n) => n + 1) }))
      })
    return () => { cancelled = true }
  }, [token, attempt])

  const handleActivate = async (preview: ActivationPreview, isRetry = false) => {
    if (!token) return
    setStatus({ kind: 'activating', preview })
    try {
      const res = await activateTwoFactor(token)
      setStatus({ kind: 'success', codes: res.recovery_codes })
    } catch (err: unknown) {
      if (isRetry && errorMessageKey(err) === 'errors.tokenInvalid') {
        // The earlier attempt may have gone through without us getting the
        // answer: the link is spent but 2FA is on, codes never shown.
        setStatus({ kind: 'error', messageKey: 'activate2fa.maybeActive', retry: null })
        return
      }
      setStatus(failure(err, () => void handleActivate(preview, true)))
    }
  }

  const nextLabel = loggedIn ? t('activate2fa.goProfile') : t('activate2fa.goLogin')
  const nextPath = loggedIn ? '/profile' : '/login'

  return (
    <div className="cmp-activate-two-factor-page flex min-h-screen items-center justify-center bg-background px-4 relative">
      <LanguageSwitcher className="absolute right-4 top-4" />
      <Card className="w-full max-w-md gap-4 p-8">
        {status.kind === 'loading' && (
          <div role="status" aria-live="polite" className="flex flex-col items-center gap-3 text-center">
            <Loader2 className="h-10 w-10 animate-spin text-muted-foreground" />
            <p className="text-sm text-muted-foreground">{t('activate2fa.loading')}</p>
          </div>
        )}
        {(status.kind === 'confirm' || status.kind === 'activating') && (
          <>
            <div className="flex flex-col items-center gap-2 text-center">
              <ShieldAlert className="h-10 w-10 text-amber-500" />
              <h1 className="text-xl font-semibold text-foreground">{t('activate2fa.confirmTitle')}</h1>
              <p className="text-sm text-muted-foreground">
                {t('activate2fa.confirmBody', { email: status.preview.email })}
              </p>
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-lg border border-border bg-muted p-4 text-sm">
              <dt className="text-muted-foreground">{t('activate2fa.when')}</dt>
              <dd className="text-foreground">
                {status.preview.requested_at
                  ? new Date(status.preview.requested_at * 1000).toLocaleString(i18n.language)
                  : '—'}
              </dd>
              <dt className="text-muted-foreground">{t('activate2fa.ip')}</dt>
              <dd className="text-foreground">{status.preview.ip || '—'}</dd>
              <dt className="text-muted-foreground">{t('activate2fa.browser')}</dt>
              <dd className="text-foreground">
                {status.preview.user_agent
                  ? (() => { const ua = parseUserAgent(status.preview.user_agent); return `${ua.browser} · ${ua.os}` })()
                  : '—'}
              </dd>
            </dl>
            <Alert variant="destructive">
              <ShieldAlert className="h-4 w-4" />
              <AlertTitle>{t('activate2fa.notYouTitle')}</AlertTitle>
              <AlertDescription>{t('activate2fa.notYouBody')}</AlertDescription>
            </Alert>
            <Button onClick={() => void handleActivate(status.preview)} disabled={status.kind === 'activating'}>
              {status.kind === 'activating' ? t('activate2fa.activating') : t('activate2fa.activate')}
            </Button>
          </>
        )}
        {status.kind === 'success' && (
          <>
            <div className="flex flex-col items-center gap-2 text-center">
              <ShieldCheck className="h-10 w-10 text-emerald-500" />
              <h1 className="text-xl font-semibold text-foreground">{t('activate2fa.successTitle')}</h1>
              {!loggedIn && <p className="text-sm text-muted-foreground">{t('activate2fa.successBody')}</p>}
            </div>
            <RecoveryCodesPanel codes={status.codes} />
            <div className="flex items-center gap-2">
              <Checkbox id="activate-ack" checked={acknowledged} onCheckedChange={(v) => setAcknowledged(v === true)} />
              <Label htmlFor="activate-ack" className="text-sm font-normal">
                {t('profile.twoFactor.acknowledgement')}
              </Label>
            </div>
            <Button disabled={!acknowledged} onClick={() => navigate(nextPath)}>{nextLabel}</Button>
          </>
        )}
        {status.kind === 'error' && (
          <div role="alert" className="flex flex-col items-center gap-3 text-center">
            <XCircle className="h-10 w-10 text-destructive" />
            <h1 className="text-xl font-semibold text-foreground">{t('activate2fa.errorTitle')}</h1>
            <p className="text-sm text-muted-foreground">{t(status.messageKey)}</p>
            {status.retry && (
              <Button variant="outline" onClick={status.retry}>{t('activate2fa.retry')}</Button>
            )}
            <Link to={nextPath} className="text-sm font-medium text-primary hover:underline">{nextLabel}</Link>
          </div>
        )}
      </Card>
    </div>
  )
}
