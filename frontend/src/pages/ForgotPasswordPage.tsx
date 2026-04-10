import { useEffect, useState, type FormEvent } from 'react'
import { Link, Navigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, CheckCircle2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { useAuthStore } from '@/stores/auth'
import { apiFetch } from '@/lib/api'

export function ForgotPasswordPage() {
  const { t } = useTranslation()
  const { user, fetchUser, initializing } = useAuthStore()
  const [email, setEmail] = useState('')
  const [loading, setLoading] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => { fetchUser() }, [fetchUser])

  if (initializing) return null
  if (user) return <Navigate to="/" replace />

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError('')
    try {
      await apiFetch('/auth/forgot-password/', {
        method: 'POST',
        body: JSON.stringify({ email }),
      })
      setSent(true)
    } catch (err: unknown) {
      const apiError = err as { status?: number }
      if (apiError.status === 429) {
        setError(t('auth.forgotPassword.tooManyAttempts'))
      } else {
        setError(t('auth.forgotPassword.error'))
      }
    } finally {
      setLoading(false)
    }
  }

  return (
    <>
      <Link
        to="/login"
        className="mb-6 flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        {t('auth.forgotPassword.back')}
      </Link>

      <h1 className="text-[28px] font-bold text-foreground">{t('auth.forgotPassword.title')}</h1>
      <p className="mb-6 text-sm text-muted-foreground">
        {t('auth.forgotPassword.subtitle')}
      </p>

      {sent && (
        <Alert className="mb-4 border-green-500/50 text-green-700 *:data-[slot=alert-description]:text-green-700/90 dark:text-green-400 dark:*:data-[slot=alert-description]:text-green-400/90">
          <CheckCircle2 />
          <AlertDescription>{t('auth.forgotPassword.success')}</AlertDescription>
        </Alert>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <div className="space-y-2">
          <Label htmlFor="email">{t('auth.login.email')}</Label>
          <Input
            id="email"
            type="email"
            placeholder={t('auth.login.emailPlaceholder')}
            value={email}
            onChange={(e) => { setEmail(e.target.value); setError('') }}
            disabled={sent}
            required
          />
        </div>

        <Button type="submit" className="w-full" disabled={loading || sent}>
          {loading ? t('auth.forgotPassword.sending') : t('auth.forgotPassword.submit')}
        </Button>
      </form>

      <p className="mt-6 text-center text-sm text-muted-foreground">
        {t('auth.forgotPassword.rememberPassword')}{' '}
        <Link to="/login" className="text-primary hover:underline">
          {t('auth.forgotPassword.backToLogin')}
        </Link>
      </p>
    </>
  )
}
