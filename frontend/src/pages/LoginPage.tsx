import { useEffect, useState, type FormEvent } from 'react'
import { Navigate, useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { AlertCircle, Globe } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
import { AuthLayout } from '@/components/auth/AuthLayout'
import { useAuthStore } from '@/stores/auth'

export function LoginPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { user, login, error, loading, clearError, fetchUser, initializing } = useAuthStore()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')

  useEffect(() => { fetchUser() }, [fetchUser])

  if (initializing) return null
  if (user) return <Navigate to="/" replace />

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    try {
      await login(email, password)
      navigate('/', { replace: true })
    } catch {
      // error is set in the store
    }
  }

  return (
    <AuthLayout
      tagline={t('auth.tagline')}
      subtitle={t('auth.taglineSubtitle')}
    >
      <h1 className="text-[28px] font-bold text-foreground">{t('auth.login.title')}</h1>
      <p className="mb-6 text-sm text-muted-foreground">
        {t('auth.login.subtitle')}
      </p>

      <Button variant="outline" className="mb-4 w-full gap-2" disabled>
        <Globe className="h-4 w-4" />
        {t('auth.login.googleSignIn')}
      </Button>

      <div className="relative mb-4">
        <div className="absolute inset-0 flex items-center">
          <span className="w-full border-t" />
        </div>
        <div className="relative flex justify-center text-xs uppercase">
          <span className="bg-background px-2 text-muted-foreground">
            {t('auth.login.orEmail')}
          </span>
        </div>
      </div>

      {error && (
        <div className="mb-4 flex items-center gap-2 rounded-lg border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="email">{t('auth.login.email')}</Label>
          <Input
            id="email"
            type="email"
            placeholder={t('auth.login.emailPlaceholder')}
            value={email}
            onChange={(e) => { setEmail(e.target.value); clearError() }}
            className={error ? 'border-destructive' : ''}
            required
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="password">{t('auth.login.password')}</Label>
          <Input
            id="password"
            type="password"
            placeholder={t('auth.login.passwordPlaceholder')}
            value={password}
            onChange={(e) => { setPassword(e.target.value); clearError() }}
            className={error ? 'border-destructive' : ''}
            required
          />
        </div>

        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Checkbox id="remember" />
            <Label htmlFor="remember" className="text-sm font-normal">
              {t('auth.login.keepLoggedIn')}
            </Label>
          </div>
          <span className="text-sm text-primary cursor-pointer">
            {t('auth.login.forgotPassword')}
          </span>
        </div>

        <Button type="submit" className="w-full" disabled={loading}>
          {loading ? t('auth.login.submitting') : t('auth.login.submit')}
        </Button>
      </form>

      <p className="mt-6 text-center text-sm text-muted-foreground">
        {t('auth.login.noAccount')}{' '}
        <a href="#" className="text-primary hover:underline">
          {t('auth.login.signUp')}
        </a>
      </p>
    </AuthLayout>
  )
}
