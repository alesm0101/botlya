import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { toast } from 'sonner'
import { CheckCircle2, Eye, EyeOff, Loader2, XCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import {
  Form, FormControl, FormField, FormItem, FormLabel, FormMessage,
} from '@/components/ui/form'
import {
  acceptInvite, confirmPendingInvite2FA, createInviteContinuation, setupPendingInvite2FA,
} from '@/lib/team'
import { useAuthStore } from '@/stores/auth'
import { Setup2FAModal } from '@/components/profile/Setup2FAModal'
import type { ConfirmResponse } from '@/lib/twoFactor'
import { LanguageSwitcher } from '@/components/auth/LanguageSwitcher'

type Phase =
  | { kind: 'form' }
  | { kind: 'submitting' }
  | { kind: 'forcedSetup'; setupToken: string; pendingInvite: boolean }
  | { kind: 'invalid' | 'expired' | 'conflict' | 'wrongUser' | 'tenantInactive'; email?: string }

interface AcceptApiError {
  status?: number
  code?: string
  detail?: string
  password?: string
  email?: string
  requires_login?: boolean
  wrong_user?: boolean
}

export function AcceptInvitePage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const finalizeLogin = useAuthStore((s) => s.finalizeLogin)
  const currentUser = useAuthStore((s) => s.user)
  const logout = useAuthStore((s) => s.logout)

  // Capture token / continuation once into state, then strip the URL —
  // keeps the secret out of back/forward history and any future Referer
  // header. The SPA carries a continuation id (one-shot, server-side
  // mapped to the real token) when the user has bounced through /login,
  // so the raw token never lives in the login page's URL.
  const [token] = useState(() => searchParams.get('token'))
  const [continuation, setContinuation] = useState<string | null>(() => searchParams.get('continuation'))
  const initialHasCredential = Boolean(searchParams.get('token') || searchParams.get('continuation'))
  const [phase, setPhase] = useState<Phase>(initialHasCredential ? { kind: 'form' } : { kind: 'invalid' })
  const [serverError, setServerError] = useState<string | null>(null)
  const [showPassword, setShowPassword] = useState(false)

  useEffect(() => {
    if (searchParams.get('token') || searchParams.get('continuation')) {
      void navigate('/accept-invite', { replace: true })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const schema = useMemo(
    () => z.object({
      first_name: z.string().trim().max(150).optional(),
      last_name: z.string().trim().max(150).optional(),
      // Optional client-side: empty for existing users; min 8 if filled
      // (server still re-runs AUTH_PASSWORD_VALIDATORS).
      password: z.union([z.literal(''), z.string().min(8, t('profile.passwordTooShort', {
        defaultValue: 'Minimum 8 characters',
      }))]).optional(),
    }),
    [t],
  )
  type FormValues = z.infer<typeof schema>

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { first_name: '', last_name: '', password: '' },
  })

  const onSubmit = async (values: FormValues) => {
    if (!token && !continuation) return
    setPhase({ kind: 'submitting' })
    setServerError(null)
    try {
      const result = await acceptInvite({
        token: continuation ? undefined : (token ?? undefined),
        continuation: continuation ?? undefined,
        first_name: values.first_name || undefined,
        last_name: values.last_name || undefined,
        password: values.password || undefined,
      })
      // Continuation is single-use server-side. After a successful
      // accept it's already consumed; clear local state so a stale
      // resubmit can't accidentally retry with a dead id.
      if (continuation) setContinuation(null)
      if ('requires_2fa_setup' in result) {
        setPhase({
          kind: 'forcedSetup',
          setupToken: result.setup_token,
          // Backend signals which 2FA flow to drive: the regular
          // /auth/me/2fa/* (existing user adds TOTP) vs the team
          // pending-invite flow that defers User creation until confirm.
          pendingInvite: Boolean(result.pending_invite),
        })
        return
      }
      await finalizeLogin(result.user)
      toast.success(t('auth.acceptInvite.successToast', { defaultValue: 'Welcome aboard!' }))
      void navigate('/', { replace: true })
    } catch (err: unknown) {
      const apiError = err as AcceptApiError
      // Existing account → must sign in first. Convert the raw token
      // to a one-shot continuation id BEFORE bouncing through /login,
      // so the token never sits in the login page's URL.
      if (apiError.status === 401 && apiError.requires_login && token) {
        try {
          const { continuation_id } = await createInviteContinuation(token)
          const next = `/accept-invite?continuation=${encodeURIComponent(continuation_id)}`
          void navigate(`/login?next=${encodeURIComponent(next)}`, { replace: true })
          return
        } catch {
          setPhase({ kind: 'form' })
          setServerError(t('common.saveError', { defaultValue: 'Could not save' }))
          return
        }
      }
      // Logged in as the wrong user.
      if (apiError.status === 403 && apiError.wrong_user) {
        setPhase({ kind: 'wrongUser', email: apiError.email })
        return
      }
      if (apiError.status === 410) {
        // The 410 has two flavors: invite expired (the historical case)
        // and tenant suspended (post 86c9qg28d). Backend tags the
        // latter with `code: tenant_inactive` so the SPA can show a
        // distinct message — telling the user to "ask the inviter to
        // resend" is misleading when the tenant can't issue any.
        if (apiError.code === 'tenant_inactive') {
          setPhase({ kind: 'tenantInactive' })
          return
        }
        setPhase({ kind: 'expired' })
        return
      }
      if (apiError.status === 409) {
        setPhase({ kind: 'conflict' })
        return
      }
      setPhase({ kind: 'form' })
      const msg = apiError.status === 429
        ? t('auth.acceptInvite.throttled', {
            defaultValue: 'Too many attempts. Please wait a minute and try again.',
          })
        : apiError.password ?? apiError.detail ?? t('common.saveError', { defaultValue: 'Could not save' })
      setServerError(msg)
      if (apiError.password) {
        form.setError('password', { message: apiError.password })
      }
    }
  }

  const handleSetupCompleted = async (result: ConfirmResponse) => {
    if (result.user) {
      await finalizeLogin(result.user)
      toast.success(t('auth.acceptInvite.successToast', { defaultValue: 'Welcome aboard!' }))
      void navigate('/', { replace: true })
    }
  }

  const handleSwitchAccount = async () => {
    try {
      await logout()
    } catch { /* ignore */ }
    if (token) {
      // Same defense-in-depth as the requires_login redirect: convert
      // the raw token to a continuation id before bouncing through
      // /login.
      try {
        const { continuation_id } = await createInviteContinuation(token)
        const next = `/accept-invite?continuation=${encodeURIComponent(continuation_id)}`
        void navigate(`/login?next=${encodeURIComponent(next)}`, { replace: true })
        return
      } catch {
        void navigate('/login', { replace: true })
        return
      }
    }
    void navigate('/login', { replace: true })
  }

  if (phase.kind === 'invalid') {
    return (
      <ErrorCard
        title={t('auth.acceptInvite.invalidTitle', { defaultValue: 'Invalid invitation' })}
        body={t('auth.acceptInvite.invalidBody', {
          defaultValue: 'This link is invalid or has already been used. Ask the person who invited you to send a new one.',
        })}
      />
    )
  }
  if (phase.kind === 'expired') {
    return (
      <ErrorCard
        title={t('auth.acceptInvite.expiredTitle', { defaultValue: 'Invitation expired' })}
        body={t('auth.acceptInvite.expiredBody', {
          defaultValue: 'This invitation has expired. Ask the person who invited you to resend it.',
        })}
      />
    )
  }
  if (phase.kind === 'tenantInactive') {
    return (
      <ErrorCard
        title={t('auth.acceptInvite.tenantInactiveTitle', { defaultValue: 'Tenant no longer active' })}
        body={t('auth.acceptInvite.tenantInactiveBody', {
          defaultValue: 'The tenant that issued this invitation is no longer active. Please contact support.',
        })}
      />
    )
  }
  if (phase.kind === 'conflict') {
    return (
      <ErrorCard
        title={t('auth.acceptInvite.conflictTitle', { defaultValue: 'Email already in use' })}
        body={t('auth.acceptInvite.conflictBody', {
          defaultValue: 'This email is registered to another tenant. Use a different email or contact support.',
        })}
      />
    )
  }
  if (phase.kind === 'wrongUser') {
    return (
      <div className="cmp-accept-invite-page flex min-h-screen items-center justify-center bg-background px-4 relative">
        <LanguageSwitcher className="absolute right-4 top-4" />
        <Card className="w-full max-w-md gap-4 p-8 text-center">
          <XCircle className="mx-auto h-10 w-10 text-amber-500" />
          <h1 className="text-xl font-semibold text-foreground">
            {t('auth.acceptInvite.wrongUserTitle', { defaultValue: 'Wrong account' })}
          </h1>
          <p className="text-sm text-muted-foreground">
            {t('auth.acceptInvite.wrongUserBody', {
              currentEmail: currentUser?.email ?? '',
              invitedEmail: phase.email ?? '',
              defaultValue: 'You are signed in as {{currentEmail}}, but this invitation is for {{invitedEmail}}. Sign out and sign in as the invited user to accept.',
            })}
          </p>
          <Button onClick={handleSwitchAccount}>
            {t('auth.acceptInvite.switchAccount', { defaultValue: 'Sign out and switch account' })}
          </Button>
        </Card>
      </div>
    )
  }
  if (phase.kind === 'forcedSetup') {
    return (
      <ForcedSetupView
        setupToken={phase.setupToken}
        pendingInvite={phase.pendingInvite}
        onCompleted={handleSetupCompleted}
        onClose={() => navigate('/login', { replace: true })}
        onTenantInactive={() => setPhase({ kind: 'tenantInactive' })}
      />
    )
  }

  // Default: form.
  return (
    <div className="cmp-accept-invite-page flex min-h-screen items-center justify-center bg-background px-4 py-10 relative">
      <LanguageSwitcher className="absolute right-4 top-4" />
      <Card className="w-full max-w-md gap-4 p-8">
        <div className="text-center">
          <CheckCircle2 className="mx-auto mb-2 h-10 w-10 text-emerald-500" />
          <h1 className="text-xl font-semibold text-foreground">
            {t('auth.acceptInvite.title', { defaultValue: 'Accept invitation' })}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t('auth.acceptInvite.subtitle', {
              defaultValue: 'Set your name and pick a password to activate your account.',
            })}
          </p>
        </div>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-3">
            <FormField
              control={form.control}
              name="first_name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('auth.acceptInvite.firstName', { defaultValue: 'First name' })}</FormLabel>
                  <FormControl>
                    <Input autoComplete="given-name" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="last_name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('auth.acceptInvite.lastName', { defaultValue: 'Last name' })}</FormLabel>
                  <FormControl>
                    <Input autoComplete="family-name" {...field} />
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
                  <FormLabel>{t('auth.acceptInvite.passwordLabel', { defaultValue: 'Password' })}</FormLabel>
                  {/* FormControl wraps the input itself, so the label and
                      aria-invalid land on it, not on the wrapper. */}
                  <div className="relative">
                    <FormControl>
                      <Input
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        placeholder="••••••••"
                        {...field}
                      />
                    </FormControl>
                    <button
                      type="button"
                      aria-label={showPassword ? t('common.hidePassword', { defaultValue: 'Hide password' }) : t('common.showPassword', { defaultValue: 'Show password' })}
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute inset-y-0 right-2 flex items-center text-muted-foreground hover:text-foreground"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  <FormMessage />
                </FormItem>
              )}
            />

            {serverError && <p className="text-sm text-destructive">{serverError}</p>}

            <Button type="submit" disabled={phase.kind === 'submitting' || (!token && !continuation)}>
              {phase.kind === 'submitting' ? (
                <>
                  <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                  {t('auth.acceptInvite.submitting', { defaultValue: 'Accepting…' })}
                </>
              ) : (
                t('auth.acceptInvite.submit', { defaultValue: 'Accept invitation' })
              )}
            </Button>
            <Link to="/login" className="text-center text-xs text-muted-foreground hover:underline">
              {t('auth.acceptInvite.backToLogin', { defaultValue: 'Back to login' })}
            </Link>
          </form>
        </Form>
      </Card>
    </div>
  )
}

/**
 * Wraps Setup2FAModal so the `api` prop has a stable identity across
 * the parent's re-renders. Without the useMemo, the inline object would
 * be a fresh reference on every render of AcceptInvitePage — and since
 * Setup2FAModal lists `api` in its setup() effect deps, every parent
 * re-render would refire the setup call and rotate the TOTP secret,
 * silently invalidating the code the user just typed.
 */
function ForcedSetupView(props: {
  setupToken: string
  pendingInvite: boolean
  onCompleted: (result: ConfirmResponse) => Promise<void>
  onClose: () => void
  onTenantInactive: () => void
}) {
  const { setupToken, pendingInvite, onCompleted, onClose, onTenantInactive } = props
  const api = useMemo(
    () => (
      pendingInvite
        ? {
            setup: (token?: string) => setupPendingInvite2FA(token!),
            confirm: (code: string, token?: string) => confirmPendingInvite2FA(token!, code),
          }
        : undefined
    ),
    [pendingInvite],
  )
  return (
    <div className="cmp-forced-setup-view flex min-h-screen items-center justify-center bg-background px-4 relative">
      <LanguageSwitcher className="absolute right-4 top-4" />
      <Setup2FAModal
        open
        onClose={onClose}
        onCompleted={onCompleted}
        setupToken={setupToken}
        api={api}
        onTenantInactive={onTenantInactive}
      />
    </div>
  )
}

function ErrorCard({ title, body }: { title: string; body: string }) {
  const { t } = useTranslation()
  return (
    <div className="cmp-error-card flex min-h-screen items-center justify-center bg-background px-4 relative">
      <LanguageSwitcher className="absolute right-4 top-4" />
      <Card className="w-full max-w-md gap-4 p-8 text-center">
        <XCircle className="mx-auto h-10 w-10 text-red-500" />
        <h1 className="text-xl font-semibold text-foreground">{title}</h1>
        <p className="text-sm text-muted-foreground">{body}</p>
        <Link to="/login" className="text-sm font-medium text-indigo-600 hover:underline">
          {t('auth.acceptInvite.backToLogin', { defaultValue: 'Back to login' })}
        </Link>
      </Card>
    </div>
  )
}
