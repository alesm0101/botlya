import { useEffect, useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { AlertCircle, Eye, EyeOff } from 'lucide-react'
import { GoogleIcon } from '@/components/icons/GoogleIcon'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { AuthLayout } from '@/components/auth/AuthLayout'
import { useAuthStore } from '@/stores/auth'

export function LoginPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { user, login, error, loading, clearError, fetchUser, initializing } = useAuthStore()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [remember, setRemember] = useState(false)

  useEffect(() => { fetchUser() }, [fetchUser])

  if (initializing) return null
  if (user) return <Navigate to="/" replace />

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    try {
      await login(email, password, remember)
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
          <div className="relative">
            <Input
              id="password"
              type={showPassword ? 'text' : 'password'}
              placeholder={t('auth.login.passwordPlaceholder')}
              value={password}
              onChange={(e) => { setPassword(e.target.value); clearError() }}
              className={`pr-10 ${error ? 'border-destructive' : ''}`}
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Switch id="remember" checked={remember} onCheckedChange={setRemember} />
            <Label htmlFor="remember" className="text-sm font-normal">
              {t('auth.login.keepLoggedIn')}
            </Label>
          </div>
          <Link to="/forgot-password" className="text-sm text-primary hover:underline">
            {t('auth.login.forgotPassword')}
          </Link>
        </div>

        <Button type="submit" className="w-full" disabled={loading}>
          {loading ? t('auth.login.submitting') : t('auth.login.submit')}
        </Button>
      </form>

      <div className="flex items-center gap-4 my-8">
        <span className="flex-1 border-t" />
        <span className="text-xs text-muted-foreground">{t('auth.login.orEmail')}</span>
        <span className="flex-1 border-t" />
      </div>

      <Button
        variant="default"
        className="w-full gap-2 bg-black text-white hover:bg-black/90"
        onClick={() => { window.location.href = `${import.meta.env.VITE_BACKEND_URL || ''}/accounts/google/login/` }}
      >
        <GoogleIcon className="h-5 w-5" />
        {t('auth.login.googleSignIn')}
      </Button>

      <p className="mt-6 text-center text-sm text-muted-foreground">
        {t('auth.login.noAccount')}{' '}
        <a href="#" className="text-primary hover:underline">
          {t('auth.login.signUp')}
        </a>
      </p>
    </AuthLayout>
  )
}
