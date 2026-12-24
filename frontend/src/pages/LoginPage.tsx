import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router'
import { Trans, useTranslation } from 'react-i18next'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { toast } from 'sonner'
import { AlertCircle, Eye, EyeOff } from 'lucide-react'
import { GoogleIcon } from '@/components/icons/GoogleIcon'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { useAuthStore } from '@/stores/auth'
import { isForcedSetup, isOtpChallenge } from '@/lib/auth'
import { loginWithOtp, type ConfirmResponse } from '@/lib/twoFactor'
import { stripSpaBase } from '@/lib/spaUrl'
import { Setup2FAModal } from '@/components/profile/Setup2FAModal'

type Step =
  | { kind: 'password' }
  | { kind: 'otp'; otpToken: string }
  | { kind: 'forcedSetup'; setupToken: string }

/** `?error=` codes from the backend's Google OAuth redirects. */
const SOCIAL_ERROR_KEYS: Record<string, string> = {
  social_cancelled: 'auth.login.socialCancelled',
  social_error: 'auth.login.socialError',
  inactive: 'auth.login.inactive',
  social_hijacked: 'auth.login.socialHijacked',
  social_unverified: 'auth.login.socialUnverified',
}

export function LoginPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { user, login, finalizeLogin, error, errorCode, loading, clearError, fetchUser, initializing } = useAuthStore()
  const [showPassword, setShowPassword] = useState(false)
  const [remember, setRemember] = useState(false)
  const [searchParams, setSearchParams] = useSearchParams()
  const [signupErrorCode, setSignupErrorCode] = useState<string | null>(
    () => searchParams.get('error'),
  )

  // Step is normally 'password'. Two ways to land in OTP / forced-setup:
  //   1. Password login returned a 2FA challenge (set in onSubmit below).
  //   2. Social adapter redirected back with ?otp_token / ?setup_token.
  // The tokens come in the URL fragment (never sent to the server, so they
  // don't land in access logs); read once and drop them from the address bar.
  const [step, setStep] = useState<Step>(() => {
    const fragment = new URLSearchParams(window.location.hash.slice(1))
    const otpToken = fragment.get('otp_token')
    const setupToken = fragment.get('setup_token')
    if (otpToken || setupToken) {
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
    }
    if (otpToken) return { kind: 'otp', otpToken }
    if (setupToken) return { kind: 'forcedSetup', setupToken }
    return { kind: 'password' }
  })

  const [otpCode, setOtpCode] = useState('')
  const [otpSubmitting, setOtpSubmitting] = useState(false)
  const [otpError, setOtpError] = useState<string | null>(null)

  const schema = z.object({
    email: z.string().email(t('auth.validation.emailInvalid')),
    password: z.string().min(1, t('auth.validation.passwordRequired')),
  })

  type FormValues = z.infer<typeof schema>

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { email: '', password: '' },
  })

  useEffect(() => {
    void fetchUser()
  }, [fetchUser])

  useEffect(() => {
    // Strip the ?error param from the URL after first read so the message
    // disappears on a subsequent navigation. Local state keeps it for render.
    if (searchParams.get('error')) {
      const next = new URLSearchParams(searchParams)
      next.delete('error')
      setSearchParams(next, { replace: true })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Honor `?next=` only for same-origin paths to avoid open-redirects.
  // We parse via URL with the current origin as base — this neutralizes
  // bypasses like `/\evil.com`, `/%2f%2fevil.com`, and protocol-relative
  // `//evil.com` that simple startsWith checks miss.
  const safeNext = (() => {
    const raw = searchParams.get('next')
    if (!raw) return '/'
    try {
      const url = new URL(raw, window.location.origin)
      if (url.origin !== window.location.origin) return '/'
      // `next` is router-relative; tolerate a full path that already
      // includes the SPA base (e.g. "/app/pages") so it isn't doubled.
      return stripSpaBase(url.pathname) + url.search + url.hash
    } catch {
      return '/'
    }
  })()

  // A Google redirect can land here while a session already exists (e.g.
  // `social_hijacked` during impersonation): the page immediately navigates
  // away, so surface the error as a toast instead of the inline alert.
  const loggedInSocialError =
    user && signupErrorCode && Object.hasOwn(SOCIAL_ERROR_KEYS, signupErrorCode)
      ? SOCIAL_ERROR_KEYS[signupErrorCode]
      : null
  // Once per page load (StrictMode re-runs effects; `t` changes on a
  // language switch).
  const socialToastShown = useRef(false)
  useEffect(() => {
    if (!loggedInSocialError || socialToastShown.current) return
    socialToastShown.current = true
    toast.error(t(loggedInSocialError))
  }, [loggedInSocialError, t])

  if (initializing) return null
  if (user) return <Navigate to={safeNext} replace />

  const onSubmit = async (values: FormValues) => {
    try {
      const result = await login(values.email, values.password, remember)
      if (isOtpChallenge(result)) {
        setStep({ kind: 'otp', otpToken: result.otp_token })
        return
      }
      if (isForcedSetup(result)) {
        setStep({ kind: 'forcedSetup', setupToken: result.setup_token })
        return
      }
      toast.success(t('auth.toasts.loggedIn'))
      void navigate(safeNext, { replace: true })
    } catch {
      // The auth store keeps the (translated) error and the alert above the
      // form shows it — no toast, so the message isn't duplicated.
    }
  }

  const submitOtp = async () => {
    if (step.kind !== 'otp') return
    setOtpSubmitting(true)
    setOtpError(null)
    try {
      const u = await loginWithOtp({ otp_token: step.otpToken, code: otpCode })
      await finalizeLogin(u)
      toast.success(t('auth.toasts.loggedIn'))
      void navigate(safeNext, { replace: true })
    } catch (err: unknown) {
      const apiError = err as { detail?: string; code?: string }
      setOtpError(apiError.detail ?? t('auth.login.otp.invalidCode', {
        defaultValue: 'Invalid code, please try again',
      }))
    } finally {
      setOtpSubmitting(false)
    }
  }

  const handleForcedSetupCompleted = async (result: ConfirmResponse) => {
    // The backend completes the login in the same /2fa/confirm/ response
    // when called via the X-Setup-Token header (forced enrollment path).
    // Crucially, this is the only viable path for social-only users —
    // they have no password to retry with. The response includes the
    // full user payload so the SPA can finalize directly.
    if (result.user) {
      await finalizeLogin(result.user)
      toast.success(t('auth.toasts.loggedIn'))
      void navigate(safeNext, { replace: true })
      return
    }
    // Fallback (shouldn't happen post-fix; defensive).
    setStep({ kind: 'password' })
    toast.success(t('auth.login.forcedSetup.completed', {
      defaultValue: '2FA configured. Please log in again to continue.',
    }))
  }

  return (
    <>
      <h1 className="cmp-login-page text-[28px] font-bold text-foreground">{t('auth.login.title')}</h1>
      <p className="mb-6 text-sm text-muted-foreground">{t('auth.login.subtitle')}</p>

      {signupErrorCode === 'not_invited' && (
        <Alert variant="destructive" className="mb-4">
          <AlertCircle />
          <AlertDescription className="flex items-center justify-between gap-2">
            <span>
              {t('auth.login.notInvited', {
                defaultValue: 'This email is not invited. Contact your administrator to request access.',
              })}
            </span>
            <Button
              type="button"
              variant="link"
              size="sm"
              onClick={() => setSignupErrorCode(null)}
              className="h-auto shrink-0 p-0 text-xs"
            >
              {t('common.dismiss', { defaultValue: 'Dismiss' })}
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {signupErrorCode && Object.hasOwn(SOCIAL_ERROR_KEYS, signupErrorCode) && (
        <Alert variant="destructive" className="mb-4">
          <AlertCircle />
          <AlertDescription className="flex items-center justify-between gap-2">
            <span>{t(SOCIAL_ERROR_KEYS[signupErrorCode])}</span>
            <Button
              type="button"
              variant="link"
              size="sm"
              onClick={() => setSignupErrorCode(null)}
              className="h-auto shrink-0 p-0 text-xs"
            >
              {t('common.dismiss', { defaultValue: 'Dismiss' })}
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {error && (
        <Alert variant="destructive" className="mb-4">
          <AlertCircle />
          <AlertDescription className="flex flex-col gap-1">
            {/* Already translated by apiFetch for coded errors. */}
            <span>{error}</span>
            {/* Invalid credentials only: accounts created for someone (by
                staff) have no password yet — point them to the reset flow.
                Lockouts, throttling and network errors don't get the hint. */}
            {errorCode === 'invalid_credentials' && (
              <span className="text-xs">
                {/* Not `<link>`: Trans parses it as the void HTML element and drops its text. */}
                <Trans
                  i18nKey="auth.login.firstTimeHint"
                  components={{ resetLink: <Link to="/forgot-password" className="font-medium underline" /> }}
                />
              </span>
            )}
          </AlertDescription>
        </Alert>
      )}

      {step.kind === 'forcedSetup' && (
        <Setup2FAModal
          open
          onClose={() => setStep({ kind: 'password' })}
          setupToken={step.setupToken}
          onCompleted={handleForcedSetupCompleted}
        />
      )}

      {step.kind === 'otp' && (
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            {t('auth.login.otp.body', {
              defaultValue: 'Enter the 6-digit code from your authenticator app, or use one of your recovery codes.',
            })}
          </p>
          <div className="flex flex-col gap-2">
            <Label htmlFor="otp-code">{t('auth.login.otp.label', { defaultValue: 'Code' })}</Label>
            <Input
              id="otp-code"
              inputMode="text"
              autoComplete="one-time-code"
              value={otpCode}
              onChange={(e) => setOtpCode(e.target.value.toUpperCase().replace(/\s/g, ''))}
              placeholder="123456 or RECOVERY01"
              maxLength={10}
            />
            {otpError && <p className="mt-1 text-sm text-destructive">{otpError}</p>}
          </div>
          <Button onClick={submitOtp} className="w-full" disabled={otpSubmitting || !otpCode}>
            {otpSubmitting
              ? t('auth.login.submitting', { defaultValue: 'Signing in…' })
              : t('auth.login.otp.submit', { defaultValue: 'Verify' })}
          </Button>
          <button
            type="button"
            onClick={() => { setStep({ kind: 'password' }); setOtpCode(''); setOtpError(null) }}
            className="w-full text-center text-xs text-muted-foreground hover:text-foreground"
          >
            {t('auth.login.otp.back', { defaultValue: 'Back to login' })}
          </button>
        </div>
      )}

      {step.kind === 'password' && (
      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
          <FormField
            control={form.control}
            name="email"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('auth.login.email')}</FormLabel>
                <FormControl>
                  <Input
                    type="email"
                    placeholder={t('auth.login.emailPlaceholder')}
                    {...field}
                    onChange={(e) => {
                      field.onChange(e)
                      clearError()
                    }}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="password"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('auth.login.password')}</FormLabel>
                <div className="relative">
                  <FormControl>
                    <Input
                      type={showPassword ? 'text' : 'password'}
                      placeholder={t('auth.login.passwordPlaceholder')}
                      className="pr-10"
                      {...field}
                      onChange={(e) => {
                        field.onChange(e)
                        clearError()
                      }}
                    />
                  </FormControl>
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    aria-label={
                      showPassword ? t('common.hidePassword') : t('common.showPassword')
                    }
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <FormMessage />
              </FormItem>
            )}
          />

          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2">
              <Switch id="remember" checked={remember} onCheckedChange={setRemember} />
              <Label htmlFor="remember" className="truncate text-sm font-normal">
                {t('auth.login.keepLoggedIn')}
              </Label>
            </div>
            <Link
              to="/forgot-password"
              className="shrink-0 whitespace-nowrap text-sm text-primary hover:underline"
            >
              {t('auth.login.forgotPassword')}
            </Link>
          </div>

          <Button type="submit" className="w-full" disabled={loading}>
            {loading ? t('auth.login.submitting') : t('auth.login.submit')}
          </Button>
        </form>
      </Form>
      )}

      {step.kind === 'password' && (
      <>
      <div className="my-8 flex items-center gap-4">
        <span className="flex-1 border-t" />
        <span className="text-xs text-muted-foreground">{t('auth.login.orEmail')}</span>
        <span className="flex-1 border-t" />
      </div>

      <Button
        variant="default"
        className="w-full gap-2 bg-gray-950 text-white hover:bg-gray-900"
        onClick={() => {
          window.location.href = `${import.meta.env.VITE_BACKEND_URL || ''}/accounts/google/login/`
        }}
      >
        <GoogleIcon className="h-5 w-5" />
        {t('auth.login.googleSignIn')}
      </Button>

      <p className="mt-6 text-center text-sm text-muted-foreground">
        {t('auth.login.noAccount')}{' '}
        <Link to="/signup" className="text-primary hover:underline">
          {t('auth.login.signUp')}
        </Link>
      </p>
      </>
      )}
    </>
  )
}
