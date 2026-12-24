import { useEffect, useState } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { toast } from 'sonner'
import { AlertCircle, CheckCircle, Eye, EyeOff } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { useAuthStore } from '@/stores/auth'
import { resetPassword } from '@/lib/auth'

export function ResetPasswordPage() {
  const { t } = useTranslation()
  const { user, fetchUser, initializing } = useAuthStore()
  const [searchParams] = useSearchParams()
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)
  const [loading, setLoading] = useState(false)
  const [success, setSuccess] = useState(false)
  const [serverError, setServerError] = useState('')

  const uid = searchParams.get('uid') || ''
  const token = searchParams.get('token') || ''

  const schema = z
    .object({
      password: z
        .string()
        .min(8, t('auth.validation.passwordMinLength'))
        .refine((v) => !/^\d+$/.test(v), t('auth.validation.passwordNotNumeric')),
      confirmPassword: z.string().min(1, t('auth.validation.confirmPasswordRequired')),
    })
    .refine((data) => data.password === data.confirmPassword, {
      message: t('auth.resetPassword.mismatch'),
      path: ['confirmPassword'],
    })

  type FormValues = z.infer<typeof schema>

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { password: '', confirmPassword: '' },
  })

  useEffect(() => {
    void fetchUser()
  }, [fetchUser])

  if (initializing) return null
  if (user) return <Navigate to="/" replace />

  if (!uid || !token) {
    return (
      <>
        <Alert variant="destructive" className="cmp-reset-password-page mb-4">
          <AlertCircle />
          <AlertDescription>{t('auth.resetPassword.invalidLink')}</AlertDescription>
        </Alert>
        <div className="mt-4 text-center">
          <Link to="/login" className="text-sm text-primary hover:underline">
            {t('auth.forgotPassword.backToLogin')}
          </Link>
        </div>
      </>
    )
  }

  const onSubmit = async (values: FormValues) => {
    setServerError('')
    setLoading(true)
    try {
      await resetPassword({ uid, token, new_password: values.password })
      setSuccess(true)
      toast.success(t('auth.resetPassword.success'))
    } catch (err: unknown) {
      const apiError = err as { detail?: string | string[] }
      const msg = Array.isArray(apiError.detail)
        ? apiError.detail.join(' ')
        : apiError.detail || t('auth.resetPassword.error')
      setServerError(msg)
      toast.error(msg)
    } finally {
      setLoading(false)
    }
  }

  return (
    <>
      <h1 className="cmp-reset-password-page text-[28px] font-bold text-foreground">
        {t('auth.resetPassword.title')}
      </h1>
      <p className="mb-6 text-sm text-muted-foreground">
        {t('auth.resetPassword.subtitle')}
      </p>

      {success && (
        <Alert className="mb-4 border-green-500/50 text-green-700 *:data-[slot=alert-description]:text-green-700/90 dark:text-green-400 dark:*:data-[slot=alert-description]:text-green-400/90">
          <CheckCircle />
          <AlertDescription>{t('auth.resetPassword.success')}</AlertDescription>
        </Alert>
      )}

      {!success && (
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            {serverError && (
              <Alert variant="destructive">
                <AlertCircle />
                <AlertDescription>{serverError}</AlertDescription>
              </Alert>
            )}

            <FormField
              control={form.control}
              name="password"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('auth.resetPassword.newPassword')}</FormLabel>
                  <div className="relative">
                    <FormControl>
                      <Input
                        type={showPassword ? 'text' : 'password'}
                        placeholder={t('auth.login.passwordPlaceholder')}
                        className="pr-10"
                        {...field}
                      />
                    </FormControl>
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                      aria-label={
                        showPassword
                          ? t('common.hidePassword')
                          : t('common.showPassword')
                      }
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                  <FormDescription>{t('auth.resetPassword.requirements')}</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="confirmPassword"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('auth.resetPassword.confirmPassword')}</FormLabel>
                  <div className="relative">
                    <FormControl>
                      <Input
                        type={showConfirm ? 'text' : 'password'}
                        placeholder={t('auth.login.passwordPlaceholder')}
                        className="pr-10"
                        {...field}
                      />
                    </FormControl>
                    <button
                      type="button"
                      onClick={() => setShowConfirm(!showConfirm)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                      aria-label={
                        showConfirm
                          ? t('common.hidePassword')
                          : t('common.showPassword')
                      }
                    >
                      {showConfirm ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                  <FormMessage />
                </FormItem>
              )}
            />

            <Button type="submit" className="w-full" disabled={loading}>
              {loading
                ? t('auth.resetPassword.submitting')
                : t('auth.resetPassword.submit')}
            </Button>
          </form>
        </Form>
      )}

      <p className="mt-6 text-center text-sm text-muted-foreground">
        <Link to="/login" className="text-primary hover:underline">
          {t('auth.forgotPassword.backToLogin')}
        </Link>
      </p>
    </>
  )
}
