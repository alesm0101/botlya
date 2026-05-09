import { useState } from 'react'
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
import { acceptInvite } from '@/lib/team'
import { useAuthStore } from '@/stores/auth'
import { Setup2FAModal } from '@/components/profile/Setup2FAModal'
import type { ConfirmResponse } from '@/lib/twoFactor'

type Phase =
  | { kind: 'form' }
  | { kind: 'submitting' }
  | { kind: 'forcedSetup'; setupToken: string }
  | { kind: 'invalid' | 'expired' | 'conflict' }

export function AcceptInvitePage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const token = searchParams.get('token')
  const finalizeLogin = useAuthStore((s) => s.finalizeLogin)

  const [phase, setPhase] = useState<Phase>(token ? { kind: 'form' } : { kind: 'invalid' })
  const [serverError, setServerError] = useState<string | null>(null)
  const [showPassword, setShowPassword] = useState(false)

  const schema = z.object({
    first_name: z.string().trim().optional(),
    last_name: z.string().trim().optional(),
    password: z.string().optional(),
  })
  type FormValues = z.infer<typeof schema>

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { first_name: '', last_name: '', password: '' },
  })

  const onSubmit = async (values: FormValues) => {
    if (!token) return
    setPhase({ kind: 'submitting' })
    setServerError(null)
    try {
      const result = await acceptInvite({
        token,
        first_name: values.first_name || undefined,
        last_name: values.last_name || undefined,
        password: values.password || undefined,
      })
      if ('requires_2fa_setup' in result) {
        setPhase({ kind: 'forcedSetup', setupToken: result.setup_token })
        return
      }
      await finalizeLogin(result.user)
      toast.success(t('auth.acceptInvite.successToast', { defaultValue: 'Welcome aboard!' }))
      navigate('/', { replace: true })
    } catch (err: unknown) {
      const apiError = err as { detail?: string; password?: string; status?: number }
      if (apiError.status === 410) {
        setPhase({ kind: 'expired' })
        return
      }
      if (apiError.status === 409) {
        setPhase({ kind: 'conflict' })
        return
      }
      setPhase({ kind: 'form' })
      const msg = apiError.password ?? apiError.detail ?? t('common.saveError', { defaultValue: 'Could not save' })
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
      navigate('/', { replace: true })
    }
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
  if (phase.kind === 'forcedSetup') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-4">
        <Setup2FAModal
          open
          onClose={() => navigate('/login', { replace: true })}
          onCompleted={handleSetupCompleted}
          setupToken={phase.setupToken}
        />
      </div>
    )
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-10">
      <Card className="w-full max-w-md gap-4 p-8">
        <div className="text-center">
          <CheckCircle2 className="mx-auto mb-2 h-10 w-10 text-emerald-500" />
          <h1 className="text-xl font-semibold text-foreground">
            {t('auth.acceptInvite.title', { defaultValue: 'Accept invitation' })}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t('auth.acceptInvite.subtitle', {
              defaultValue: 'Fill the fields below if this is your first time. If your email is already registered, just click Accept.',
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
                  <FormLabel>{t('auth.acceptInvite.passwordLabel', { defaultValue: 'Password (only if creating an account)' })}</FormLabel>
                  <FormControl>
                    <div className="relative">
                      <Input
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        placeholder="••••••••"
                        {...field}
                      />
                      <button
                        type="button"
                        aria-label={showPassword ? t('common.hidePassword', { defaultValue: 'Hide password' }) : t('common.showPassword', { defaultValue: 'Show password' })}
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute inset-y-0 right-2 flex items-center text-muted-foreground hover:text-foreground"
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            {serverError && <p className="text-sm text-destructive">{serverError}</p>}

            <Button type="submit" disabled={phase.kind === 'submitting'}>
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

function ErrorCard({ title, body }: { title: string; body: string }) {
  const { t } = useTranslation()
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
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
