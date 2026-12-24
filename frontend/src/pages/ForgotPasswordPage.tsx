import { useEffect, useState } from 'react'
import { Link, Navigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { toast } from 'sonner'
import { ArrowLeft, CheckCircle2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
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
import { forgotPassword } from '@/lib/auth'

export function ForgotPasswordPage() {
  const { t } = useTranslation()
  const { user, fetchUser, initializing } = useAuthStore()
  const [loading, setLoading] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')

  const schema = z.object({
    email: z.string().email(t('auth.validation.emailInvalid')),
  })

  type FormValues = z.infer<typeof schema>

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { email: '' },
  })

  useEffect(() => {
    void fetchUser()
  }, [fetchUser])

  if (initializing) return null
  if (user) return <Navigate to="/" replace />

  const onSubmit = async (values: FormValues) => {
    setLoading(true)
    setError('')
    try {
      await forgotPassword({ email: values.email })
      setSent(true)
      toast.success(t('auth.forgotPassword.success'))
    } catch (err: unknown) {
      const apiError = err as { status?: number }
      const msg =
        apiError.status === 429
          ? t('auth.forgotPassword.tooManyAttempts')
          : t('auth.forgotPassword.error')
      setError(msg)
      toast.error(msg)
    } finally {
      setLoading(false)
    }
  }

  return (
    <>
      <Link
        to="/login"
        className="cmp-forgot-password-page mb-6 flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        {t('auth.forgotPassword.back')}
      </Link>

      <h1 className="text-[28px] font-bold text-foreground">
        {t('auth.forgotPassword.title')}
      </h1>
      <p className="mb-6 text-sm text-muted-foreground">
        {t('auth.forgotPassword.subtitle')}
      </p>

      {sent && (
        <Alert className="mb-4 border-green-500/50 text-green-700 *:data-[slot=alert-description]:text-green-700/90 dark:text-green-400 dark:*:data-[slot=alert-description]:text-green-400/90">
          <CheckCircle2 />
          <AlertDescription>{t('auth.forgotPassword.success')}</AlertDescription>
        </Alert>
      )}

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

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
                    disabled={sent}
                    {...field}
                    onChange={(e) => {
                      field.onChange(e)
                      setError('')
                    }}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <Button type="submit" className="w-full" disabled={loading || sent}>
            {loading ? t('auth.forgotPassword.sending') : t('auth.forgotPassword.submit')}
          </Button>
        </form>
      </Form>

      <p className="mt-6 text-center text-sm text-muted-foreground">
        {t('auth.forgotPassword.rememberPassword')}{' '}
        <Link to="/login" className="text-primary hover:underline">
          {t('auth.forgotPassword.backToLogin')}
        </Link>
      </p>
    </>
  )
}
