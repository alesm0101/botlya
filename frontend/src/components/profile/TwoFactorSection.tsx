import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Loader2, ShieldCheck, ShieldOff } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  getTwoFactorStatus,
  regenerateRecoveryCodes,
  type StatusResponse,
} from '@/lib/twoFactor'
import { useAuthStore } from '@/stores/auth'
import { Setup2FAModal } from './Setup2FAModal'
import { Disable2FAModal } from './Disable2FAModal'

export function TwoFactorSection() {
  const { t } = useTranslation()
  const user = useAuthStore((s) => s.user)
  const [status, setStatus] = useState<StatusResponse | null>(null)
  const [setupOpen, setSetupOpen] = useState(false)
  const [disableOpen, setDisableOpen] = useState(false)
  const [regenOpen, setRegenOpen] = useState(false)
  const [regenPassword, setRegenPassword] = useState('')
  const [regenSubmitting, setRegenSubmitting] = useState(false)
  const [newCodes, setNewCodes] = useState<string[] | null>(null)

  const refresh = useCallback(async () => {
    try {
      const s = await getTwoFactorStatus()
      setStatus(s)
    } catch {
      // Unknown status: assume the strictest policy the user can be under
      // (the backend refuses a disable it doesn't allow anyway).
      const me = useAuthStore.getState().user
      setStatus({
        enabled: false,
        recovery_codes_remaining: 0,
        tenant_required: Boolean(me?.tenant_require_2fa),
        staff_required: Boolean(me?.is_staff || me?.is_superuser),
      })
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const handleRegenerate = async () => {
    setRegenSubmitting(true)
    try {
      const res = await regenerateRecoveryCodes(regenPassword)
      setNewCodes(res.recovery_codes)
      setRegenOpen(false)
      setRegenPassword('')
      await refresh()
    } catch (err: unknown) {
      const apiError = err as { current_password?: string; detail?: string }
      toast.error(apiError.current_password ?? apiError.detail ?? t('common.saveError', { defaultValue: 'Could not save' }))
    } finally {
      setRegenSubmitting(false)
    }
  }

  const tenantRequired = status?.tenant_required ?? user?.tenant_require_2fa ?? false
  // Disabling is refused for tenants that enforce 2FA and for platform staff.
  const required = tenantRequired || Boolean(status?.staff_required)
  const enabled = status?.enabled ?? false

  if (status === null) {
    return (
      <div className="cmp-two-factor-section flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        {t('profile.twoFactor.loading', { defaultValue: 'Loading…' })}
      </div>
    )
  }

  return (
    <>
      <div className="cmp-two-factor-section flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-50 text-emerald-500 dark:bg-emerald-950/30 dark:text-emerald-400">
            {enabled ? <ShieldCheck className="h-4 w-4" /> : <ShieldOff className="h-4 w-4" />}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <p className="text-sm font-medium text-foreground">
                {t('profile.twoFactor.title', { defaultValue: 'Two-factor authentication' })}
              </p>
              {enabled && tenantRequired && (
                <Badge variant="outline" className="text-xs">
                  {t('profile.twoFactor.requiredByTenant', { defaultValue: 'Required by tenant' })}
                </Badge>
              )}
              {!tenantRequired && status?.staff_required && (
                <Badge variant="outline" className="text-xs">
                  {t('profile.twoFactor.requiredForStaff', { defaultValue: 'Required for platform staff' })}
                </Badge>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              {enabled
                ? t('profile.twoFactor.enabledHint', {
                    count: status.recovery_codes_remaining,
                    defaultValue: 'Enabled. {{count}} recovery codes remaining.',
                  })
                : t('profile.twoFactor.disabledHint', {
                    defaultValue: 'Add a second step to login with an authenticator app.',
                  })}
            </p>
          </div>
        </div>
        <div className="flex flex-col items-end gap-2">
          {enabled ? (
            <>
              {!required && (
                <Button variant="outline" size="sm" onClick={() => setDisableOpen(true)}>
                  {t('profile.twoFactor.disable', { defaultValue: 'Disable' })}
                </Button>
              )}
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setRegenOpen(true)}
                className="text-xs"
              >
                {t('profile.twoFactor.regenerateCodes', { defaultValue: 'Regenerate recovery codes' })}
              </Button>
            </>
          ) : (
            <Button variant="outline" size="sm" onClick={() => setSetupOpen(true)}>
              {t('profile.twoFactor.enable', { defaultValue: 'Enable' })}
            </Button>
          )}
        </div>
      </div>

      <Setup2FAModal
        open={setupOpen}
        onClose={() => setSetupOpen(false)}
        onCompleted={() => { void refresh() }}
      />
      <Disable2FAModal
        open={disableOpen}
        onClose={() => setDisableOpen(false)}
        onDisabled={refresh}
      />

      <AlertDialog open={regenOpen} onOpenChange={(v) => !v && setRegenOpen(false)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('profile.twoFactor.regenerateTitle', { defaultValue: 'Regenerate recovery codes?' })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('profile.twoFactor.regenerateBody', {
                defaultValue: 'Your existing codes will stop working immediately. You will see the 10 new codes once.',
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="my-2">
            <Label htmlFor="regen-pw">
              {t('profile.currentPassword', { defaultValue: 'Current password' })}
            </Label>
            <Input
              id="regen-pw"
              type="password"
              autoComplete="current-password"
              value={regenPassword}
              onChange={(e) => setRegenPassword(e.target.value)}
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel', { defaultValue: 'Cancel' })}</AlertDialogCancel>
            <AlertDialogAction onClick={handleRegenerate} disabled={regenSubmitting || !regenPassword}>
              {regenSubmitting
                ? t('common.saving', { defaultValue: 'Saving…' })
                : t('profile.twoFactor.regenerateConfirm', { defaultValue: 'Regenerate' })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Show new codes once after regeneration. */}
      <AlertDialog open={newCodes !== null} onOpenChange={(v) => !v && setNewCodes(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('profile.twoFactor.saveCodesTitle', { defaultValue: 'Save your recovery codes' })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('profile.twoFactor.codesAlertBody', {
                defaultValue: 'These are your only way back in if you lose your phone. They will not be shown again.',
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="grid grid-cols-2 gap-2 rounded-lg border border-border bg-muted p-4 font-mono text-sm">
            {(newCodes ?? []).map((c) => (
              <div key={c} className="text-foreground">{c}</div>
            ))}
          </div>
          <AlertDialogFooter>
            <AlertDialogAction onClick={() => setNewCodes(null)}>
              {t('profile.twoFactor.done', { defaultValue: 'Done' })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
