import { useEffect, useState, type FormEvent } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { AlertCircle, CheckCircle, Eye, EyeOff } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { AuthLayout } from '@/components/auth/AuthLayout'
import { useAuthStore } from '@/stores/auth'
import { apiFetch } from '@/lib/api'

export function ResetPasswordPage() {
  const { t } = useTranslation()
  const { user, fetchUser, initializing } = useAuthStore()
  const [searchParams] = useSearchParams()
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)
  const [loading, setLoading] = useState(false)
  const [success, setSuccess] = useState(false)
  const [error, setError] = useState('')

  const uid = searchParams.get('uid') || ''
  const token = searchParams.get('token') || ''

  useEffect(() => { fetchUser() }, [fetchUser])

  if (initializing) return null
  if (user) return <Navigate to="/" replace />

  if (!uid || !token) {
    return (
      <AuthLayout
        tagline={t('auth.tagline')}
        subtitle={t('auth.taglineSubtitle')}
      >
        <div className="flex flex-col items-center gap-4 py-8 text-center">
          <AlertCircle className="h-12 w-12 text-destructive" />
          <p className="text-sm text-muted-foreground">
            {t('auth.resetPassword.invalidLink')}
          </p>
          <Link to="/login" className="text-sm text-primary hover:underline">
            {t('auth.forgotPassword.backToLogin')}
          </Link>
        </div>
      </AuthLayout>
    )
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError('')

    if (password !== confirmPassword) {
      setError(t('auth.resetPassword.mismatch'))
      return
    }

    setLoading(true)
    try {
      await apiFetch('/auth/reset-password/', {
        method: 'POST',
        body: JSON.stringify({ uid, token, new_password: password }),
      })
      setSuccess(true)
    } catch (err: unknown) {
      const apiError = err as { detail?: string }
      setError(apiError.detail || t('auth.resetPassword.error'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthLayout
      tagline={t('auth.tagline')}
      subtitle={t('auth.taglineSubtitle')}
    >
      <h1 className="text-[28px] font-bold text-foreground">{t('auth.resetPassword.title')}</h1>
      <p className="mb-6 text-sm text-muted-foreground">
        {t('auth.resetPassword.subtitle')}
      </p>

      {success ? (
        <div className="flex flex-col items-center gap-4 py-8 text-center">
          <CheckCircle className="h-12 w-12 text-green-500" />
          <p className="text-sm text-muted-foreground">
            {t('auth.resetPassword.success')}
          </p>
          <Link to="/login" className="text-sm text-primary hover:underline">
            {t('auth.forgotPassword.backToLogin')}
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="flex items-center gap-2 rounded-lg border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {error}
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="password">{t('auth.resetPassword.newPassword')}</Label>
            <div className="relative">
              <Input
                id="password"
                type={showPassword ? 'text' : 'password'}
                placeholder={t('auth.login.passwordPlaceholder')}
                value={password}
                onChange={(e) => { setPassword(e.target.value); setError('') }}
                className="pr-10"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                aria-label={showPassword ? t('common.hidePassword') : t('common.showPassword')}
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="confirmPassword">{t('auth.resetPassword.confirmPassword')}</Label>
            <div className="relative">
              <Input
                id="confirmPassword"
                type={showConfirm ? 'text' : 'password'}
                placeholder={t('auth.login.passwordPlaceholder')}
                value={confirmPassword}
                onChange={(e) => { setConfirmPassword(e.target.value); setError('') }}
                className="pr-10"
                required
              />
              <button
                type="button"
                onClick={() => setShowConfirm(!showConfirm)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                aria-label={showConfirm ? t('common.hidePassword') : t('common.showPassword')}
              >
                {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <Button type="submit" className="w-full" disabled={loading}>
            {loading ? t('auth.resetPassword.submitting') : t('auth.resetPassword.submit')}
          </Button>
        </form>
      )}
    </AuthLayout>
  )
}
