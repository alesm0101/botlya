import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { localizedErrorOr } from '@/lib/api'
import { disableTwoFactor } from '@/lib/twoFactor'
import { useAuthStore } from '@/stores/auth'

interface Props {
  open: boolean
  onClose: () => void
  onDisabled?: () => void
}

export function Disable2FAModal({ open, onClose, onDisabled }: Props) {
  const { t } = useTranslation()
  const user = useAuthStore((s) => s.user)
  const hasPassword = user?.has_password !== false

  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleClose = () => {
    setPassword('')
    setCode('')
    setError(null)
    onClose()
  }

  const handleSubmit = async () => {
    setSubmitting(true)
    setError(null)
    try {
      await disableTwoFactor({
        current_password: hasPassword ? password : '',
        code,
      })
      toast.success(t('profile.twoFactor.disabledToast', { defaultValue: '2FA disabled' }))
      onDisabled?.()
      handleClose()
    } catch (err: unknown) {
      const apiError = err as { current_password?: string; code?: string; detail?: string }
      // `detail` is already localized for coded errors (invalid_otp,
      // staff_2fa_required, hijacked_session…) by apiFetch.
      setError(apiError.current_password ?? localizedErrorOr(err, t('common.saveError', { defaultValue: 'Could not save' })))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !v && handleClose()}>
      <DialogContent className="cmp-disable-2fa-modal sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {t('profile.twoFactor.disableTitle', { defaultValue: 'Disable two-factor authentication' })}
          </DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <p className="text-sm text-muted-foreground">
            {t('profile.twoFactor.disableBody', {
              defaultValue: 'Confirm your password and enter a current code to remove 2FA from your account.',
            })}
          </p>
          {hasPassword && (
            <div>
              <Label htmlFor="disable-pw">
                {t('profile.currentPassword', { defaultValue: 'Current password' })}
              </Label>
              <Input
                id="disable-pw"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
          )}
          <div>
            <Label htmlFor="disable-code">
              {t('profile.twoFactor.codeLabel', { defaultValue: '6-digit code' })}
            </Label>
            <Input
              id="disable-code"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              placeholder="123456"
            />
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={handleClose} disabled={submitting}>
            {t('common.cancel', { defaultValue: 'Cancel' })}
          </Button>
          <Button
            variant="destructive"
            onClick={handleSubmit}
            disabled={submitting || code.length !== 6 || (hasPassword && !password)}
          >
            {submitting
              ? t('common.saving', { defaultValue: 'Saving…' })
              : t('profile.twoFactor.disableConfirm', { defaultValue: 'Disable 2FA' })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
