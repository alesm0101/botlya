import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Loader2, ShieldCheck, ShieldOff } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import {
  AlertDialog, AlertDialogAction, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  getTwoFactorStatus,
  type StatusResponse,
} from '@/lib/twoFactor'
import { useAuthStore } from '@/stores/auth'
import { Setup2FAModal } from './Setup2FAModal'
import { Disable2FAModal } from './Disable2FAModal'
import { RegenerateCodesDialog } from './RegenerateCodesDialog'
import { RecoveryCodesPanel } from './RecoveryCodesPanel'

/** Status fetch failed: assume the strictest policy the user can be under
 *  (the backend refuses a disable it doesn't allow anyway). */
function unknownStatus(): StatusResponse {
  const me = useAuthStore.getState().user
  return {
    enabled: false,
    recovery_codes_remaining: 0,
    tenant_required: Boolean(me?.tenant_require_2fa),
    staff_required: Boolean(me?.is_staff || me?.is_superuser),
  }
}

export function TwoFactorSection() {
  const { t } = useTranslation()
  const user = useAuthStore((s) => s.user)
  const [status, setStatus] = useState<StatusResponse | null>(null)
  const [setupOpen, setSetupOpen] = useState(false)
  const [disableOpen, setDisableOpen] = useState(false)
  const [regenOpen, setRegenOpen] = useState(false)
  const [newCodes, setNewCodes] = useState<string[] | null>(null)
  const [codesSaved, setCodesSaved] = useState(false)
  const closeNewCodes = () => {
    setNewCodes(null)
    setCodesSaved(false)
  }

  const refresh = useCallback(async () => {
    try {
      setStatus(await getTwoFactorStatus())
    } catch {
      setStatus(unknownStatus())
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    getTwoFactorStatus()
      .then((s) => { if (!cancelled) setStatus(s) })
      .catch(() => { if (!cancelled) setStatus(unknownStatus()) })
    return () => { cancelled = true }
  }, [])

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

      <RegenerateCodesDialog
        open={regenOpen}
        onClose={() => setRegenOpen(false)}
        onRegenerated={(codes) => { setNewCodes(codes); void refresh() }}
      />

      {/* Show new codes once after regeneration: the old ones are already
          dead, so the dialog only closes after "I saved them". */}
      <AlertDialog open={newCodes !== null} onOpenChange={(v) => { if (!v && codesSaved) closeNewCodes() }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('profile.twoFactor.saveCodesTitle', { defaultValue: 'Save your recovery codes' })}
            </AlertDialogTitle>
            <AlertDialogDescription className="sr-only">
              {t('profile.twoFactor.saveCodesDescription')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <RecoveryCodesPanel codes={newCodes ?? []} />
          <div className="flex items-center gap-2">
            <Checkbox id="regen-ack" checked={codesSaved} onCheckedChange={(v) => setCodesSaved(v === true)} />
            <Label htmlFor="regen-ack" className="text-sm font-normal">
              {t('profile.twoFactor.acknowledgement')}
            </Label>
          </div>
          <AlertDialogFooter>
            <AlertDialogAction onClick={closeNewCodes} disabled={!codesSaved}>
              {t('profile.twoFactor.done', { defaultValue: 'Done' })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
