import { useEffect, useState, type FormEvent } from 'react'
import { Link, Navigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, CheckCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { AuthLayout } from '@/components/auth/AuthLayout'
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
    } catch {
      setError(t('auth.forgotPassword.error'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthLayout
      tagline={t('auth.tagline')}
      subtitle={t('auth.taglineSubtitle')}
    >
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

      {sent ? (
        <div className="flex flex-col items-center gap-4 py-8 text-center">
          <CheckCircle className="h-12 w-12 text-green-500" />
          <p className="text-sm text-muted-foreground">
            {t('auth.forgotPassword.success')}
          </p>
          <Link to="/login" className="text-sm text-primary hover:underline">
            {t('auth.forgotPassword.backToLogin')}
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="rounded-lg border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive">
              {error}
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="email">{t('auth.forgotPassword.email')}</Label>
            <Input
              id="email"
              type="email"
              placeholder={t('auth.login.emailPlaceholder')}
              value={email}
              onChange={(e) => { setEmail(e.target.value); setError('') }}
              required
            />
          </div>

          <Button type="submit" className="w-full" disabled={loading}>
            {loading ? t('auth.forgotPassword.sending') : t('auth.forgotPassword.submit')}
          </Button>
        </form>
      )}
    </AuthLayout>
  )
}
