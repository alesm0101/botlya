import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useTranslation } from 'react-i18next'
import { Button } from '@/shared/ui/button'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/shared/ui/dialog'
import {
  Form, FormControl, FormField, FormItem, FormLabel, FormMessage,
} from '@/shared/ui/form'
import { Input } from '@/shared/ui/input'
import { ReauthAlert } from '@/shared/components/ReauthAlert'
import { useRetranslateErrors } from '@/shared/hooks/useRetranslateErrors'
import { errorMessageKey, isReauthRequired } from '@/shared/api/client'
import { useAuthStore } from '@/shared/stores/auth'

/** Rejection of `requestStepUp` when the user closes the dialog. */
export class StepUpCancelled extends Error {
  constructor() {
    super('step-up cancelled')
    this.name = 'StepUpCancelled'
  }
}

export function isStepUpCancelled(err: unknown): boolean {
  return err instanceof StepUpCancelled
}

type Action = (currentPassword?: string) => Promise<unknown>
interface Pending {
  action: Action
  resolve: (value: unknown) => void
  reject: (reason: unknown) => void
}

const buildSchema = (t: ReturnType<typeof useTranslation>['t']) =>
  z.object({ current_password: z.string().min(1, t('auth.validation.required')) })
type FormValues = z.infer<ReturnType<typeof buildSchema>>

/**
 * The backend's one re-authentication rule (`api.reauth.step_up`) on the
 * SPA side, for actions without a password field of their own (owner
 * changes, turning off the tenant's 2FA, activating 2FA).
 *
 * `requestStepUp(action)`: accounts with a password are asked for it and
 * `action(password)` runs from the dialog (a wrong password stays in the
 * dialog); passwordless accounts run `action()` directly and, on
 * `reauth_required`, see the "log out and log in again" alert. Rejects
 * with `StepUpCancelled` when the dialog is closed — callers ignore that.
 */
export function useStepUp() {
  const { t } = useTranslation()
  const hasPassword = useAuthStore((s) => s.user?.has_password !== false)
  const [mode, setMode] = useState<'password' | 'reauth' | null>(null)
  const pending = useRef<Pending | null>(null)

  const schema = useMemo(() => buildSchema(t), [t])
  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: { current_password: '' } })
  useRetranslateErrors(form)

  useEffect(() => {
    if (mode === 'password') form.reset({ current_password: '' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode])

  const requestStepUp = useCallback(<T,>(action: (currentPassword?: string) => Promise<T>): Promise<T> => (
    new Promise<T>((resolve, reject) => {
      pending.current = { action, resolve: resolve as (v: unknown) => void, reject }
      if (hasPassword) {
        setMode('password')
        return
      }
      action(undefined).then(resolve, (err: unknown) => {
        if (isReauthRequired(err)) {
          setMode('reauth')
        } else {
          pending.current = null
          reject(err)
        }
      })
    })
  ), [hasPassword])

  const close = () => {
    pending.current?.reject(new StepUpCancelled())
    pending.current = null
    setMode(null)
  }

  const onSubmit = async (values: FormValues) => {
    const current = pending.current
    if (!current) return
    try {
      const result = await current.action(values.current_password)
      pending.current = null
      setMode(null)
      current.resolve(result)
    } catch (err: unknown) {
      const key = errorMessageKey(err)
      if (key === 'errors.currentPasswordInvalid' || key === 'errors.locked') {
        form.setError('current_password', { type: 'server', message: t(key) })
        return
      }
      pending.current = null
      setMode(null)
      current.reject(err)
    }
  }

  const stepUpDialog = (
    <Dialog open={mode !== null} onOpenChange={(open) => { if (!open) close() }}>
      <DialogContent className="cmp-step-up-dialog sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{t('stepUp.title')}</DialogTitle>
          <DialogDescription>{t('stepUp.body')}</DialogDescription>
        </DialogHeader>
        {mode === 'reauth' ? (
          <ReauthAlert />
        ) : (
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
              <FormField
                control={form.control}
                name="current_password"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('profile.currentPassword', { defaultValue: 'Current password' })}</FormLabel>
                    <FormControl>
                      {/* oxlint-disable-next-line jsx-a11y/no-autofocus -- the dialog's only field; the user just opened it to type here */}
                      <Input type="password" autoComplete="current-password" autoFocus {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <DialogFooter>
                <Button type="button" variant="outline" onClick={close} disabled={form.formState.isSubmitting}>
                  {t('common.cancel')}
                </Button>
                <Button type="submit" disabled={form.formState.isSubmitting}>
                  {t('stepUp.confirm')}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        )}
      </DialogContent>
    </Dialog>
  )

  return { requestStepUp, stepUpDialog }
}
