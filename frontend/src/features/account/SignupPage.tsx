import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'

export function SignupPage() {
  const { t } = useTranslation()
  return (
    <div className="cmp-signup-page space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-foreground">
          {t('auth.signup.title')}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {t('auth.signup.comingSoon')}
        </p>
      </div>
      <Link to="/login" className="inline-block text-sm text-primary hover:underline">
        {t('auth.signup.backToLogin')}
      </Link>
    </div>
  )
}
