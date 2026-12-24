import { useEffect, useEffectEvent, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { useTranslation } from 'react-i18next'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RecoveryCodesPanel } from '@/components/profile/RecoveryCodesPanel'
import { isStepUpCancelled, useStepUp } from '@/hooks/useStepUp'
import { localizedErrorOr } from '@/lib/api'
import {
  confirmTwoFactor,
  setupTwoFactor,
  type ConfirmResponse,
  type SetupResponse,
} from '@/lib/twoFactor'
import { useOpenCount } from '@/hooks/useOpenCount'

type Step = 'qr' | 'codes' | 'emailSent' | 'done'

/** Pluggable backend for the modal — defaults to the regular logged-in
 *  user 2FA endpoints (`/auth/me/2fa/{setup,confirm}/`). The team
 *  pending-invite flow passes alternates that hit the team endpoints
 *  instead, so the deferred-creation path can reuse the same QR + code
 *  + recovery-codes UI without duplicating it. */
interface Setup2FAApi {
  setup: (setupToken?: string) => Promise<SetupResponse>
  confirm: (code: string, setupToken?: string) => Promise<ConfirmResponse>
}

const DEFAULT_API: Setup2FAApi = {
  setup: setupTwoFactor,
  confirm: confirmTwoFactor,
}

interface Props {
  open: boolean
  onClose: () => void
  /** Optional setup token used during forced enrollment when the user is
   *  not yet authenticated (tenant.require_2fa flow). For the regular
   *  opt-in flow (user already logged in), leave it undefined. */
  setupToken?: string
  /** Called after the recovery codes step completes successfully. The
   *  `user` argument is present only when the backend completed the
   *  login in the same response (forced-setup path); regular opt-in
   *  flows pass `undefined`. */
  onCompleted?: (result: ConfirmResponse) => void
  /** Override the backend endpoints. See `Setup2FAApi`. */
  api?: Setup2FAApi
  /** Optional handler for HTTP 410 from the confirm endpoint — the
   *  pending-invite flow uses this to signal that the tenant was
   *  suspended mid-enrollment. Without it, the machine-readable
   *  `code` field would render as a bare identifier under the TOTP
   *  input. Parents that wire it (`AcceptInvitePage`) typically
   *  transition into a dedicated error phase instead. */
  onTenantInactive?: () => void
}


/** Remounts on every open so the form and local state start fresh. */
export function Setup2FAModal(props: Props) {
  return <Setup2FAModalContent key={useOpenCount(props.open)} {...props} />
}

function Setup2FAModalContent({ open, onClose, setupToken, onCompleted, api = DEFAULT_API, onTenantInactive }: Props) {
  const { t } = useTranslation()
  const { requestStepUp, stepUpDialog } = useStepUp()
  const [step, setStep] = useState<Step>('qr')
  const [otpauthUri, setOtpauthUri] = useState<string | null>(null)
  const [code, setCode] = useState('')
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([])
  const [confirmResponse, setConfirmResponse] = useState<ConfirmResponse | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [acknowledged, setAcknowledged] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const showSetupError = useEffectEvent((err: unknown) => {
    setError(localizedErrorOr(err, t('profile.twoFactor.setupError', { defaultValue: 'Could not start setup' })))
  })

  // Every setup call issues a new secret and invalidates the QR already
  // scanned, so it runs once per open: not again on a language switch
  // (hence the error text through an effect event, not `t` in the deps).
  useEffect(() => {
    if (!open) return
    let cancelled = false
    api.setup(setupToken)
      .then((res) => { if (!cancelled) setOtpauthUri(res.otpauth_uri) })
      .catch((err: unknown) => { if (!cancelled) showSetupError(err) })
    return () => { cancelled = true }
  }, [open, setupToken, api])

  const handleConfirm = async () => {
    setSubmitting(true)
    setError(null)
    try {
      // From a session (no setup token, default endpoints) activating an
      // authenticator re-authenticates (see useStepUp).
      const res: ConfirmResponse = !setupToken && api === DEFAULT_API
        ? await requestStepUp((currentPassword) => confirmTwoFactor(code, undefined, currentPassword ?? ''))
        : await api.confirm(code, setupToken)
      if (res.code === 'staff_2fa_email_sent') {
        // Staff/superuser first device: activated from an emailed link.
        setStep('emailSent')
        return
      }
      setRecoveryCodes(res.recovery_codes ?? [])
      setConfirmResponse(res)
      setStep('codes')
    } catch (err: unknown) {
      if (isStepUpCancelled(err)) return
      const apiError = err as { status?: number; code?: string; detail?: string }
      // HTTP 410 from the pending-invite confirm endpoint signals the
      // tenant was suspended after the user started 2FA enrollment.
      // The modal can't recover — escalate to the parent so it can
      // render a proper error phase instead of leaving the user stuck
      // on the QR step with `tenant_inactive` rendered as a bare
      // machine string under the TOTP input.
      if (apiError.status === 410 && onTenantInactive) {
        onTenantInactive()
        return
      }
      // Known codes (`invalid_otp`, `locked`, `token_invalid`…) come
      // translated; anything else gets a generic translated message.
      setError(localizedErrorOr(err, t('profile.twoFactor.invalidCode', { defaultValue: 'Invalid code' })))
    } finally {
      setSubmitting(false)
    }
  }

  const handleDone = () => {
    setStep('done')
    if (confirmResponse) {
      onCompleted?.(confirmResponse)
      setConfirmResponse(null)
    }
    onClose()
  }

  return (
    <>
    <Dialog open={open} onOpenChange={(v) => { if (!v && step !== 'codes') onClose() }}>
      <DialogContent className="cmp-setup-2fa-modal sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {step === 'codes'
              ? t('profile.twoFactor.saveCodesTitle', { defaultValue: 'Save your recovery codes' })
              : step === 'emailSent'
                ? t('profile.twoFactor.emailSentTitle', { defaultValue: 'Check your email' })
                : t('profile.twoFactor.setupTitle', { defaultValue: 'Set up two-factor authentication' })}
          </DialogTitle>
          <DialogDescription className="sr-only">
            {step === 'codes'
              ? t('profile.twoFactor.saveCodesDescription', {
                defaultValue: 'Save your one-time recovery codes before closing.',
              })
              : step === 'emailSent'
                ? t('profile.twoFactor.emailSentBody')
                : t('profile.twoFactor.setupDescription', {
                defaultValue: 'Scan the QR code with an authenticator app and enter the 6-digit code to enable two-factor authentication.',
              })}
          </DialogDescription>
        </DialogHeader>

        {step === 'qr' && (
          <div className="flex flex-col gap-4">
            <p className="text-sm text-muted-foreground">
              {t('profile.twoFactor.setupBody', {
                defaultValue: 'Scan the QR with Google Authenticator, Authy, 1Password or any TOTP app. Then enter the 6-digit code below to confirm.',
              })}
            </p>
            <div className="flex justify-center rounded-lg border border-border bg-background p-6">
              {otpauthUri ? (
                <QRCodeSVG value={otpauthUri} size={180} level="M" />
              ) : (
                <Loader2 className="h-10 w-10 animate-spin text-muted-foreground" />
              )}
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="totp-code">
                {t('profile.twoFactor.codeLabel', { defaultValue: '6-digit code' })}
              </Label>
              <Input
                id="totp-code"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                placeholder="123456"
              />
              {error && <p className="mt-1 text-sm text-destructive">{error}</p>}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={onClose} disabled={submitting}>
                {t('common.cancel', { defaultValue: 'Cancel' })}
              </Button>
              <Button onClick={handleConfirm} disabled={submitting || code.length !== 6}>
                {submitting
                  ? t('profile.twoFactor.confirming', { defaultValue: 'Confirming…' })
                  : t('profile.twoFactor.confirm', { defaultValue: 'Confirm' })}
              </Button>
            </DialogFooter>
          </div>
        )}

        {step === 'emailSent' && (
          <div className="flex flex-col gap-4">
            <p className="text-sm text-muted-foreground">
              {t('profile.twoFactor.emailSentBody', {
                defaultValue: 'Platform staff accounts activate their first authenticator from a link we just emailed you (valid for 30 minutes). Open it, save your recovery codes, then log in with your password and a code.',
              })}
            </p>
            <DialogFooter>
              <Button onClick={onClose}>
                {t('common.close', { defaultValue: 'Close' })}
              </Button>
            </DialogFooter>
          </div>
        )}

        {step === 'codes' && (
          <div className="flex flex-col gap-4">
            <RecoveryCodesPanel codes={recoveryCodes} />
            <div className="flex items-center gap-2">
              <Checkbox
                id="ack"
                checked={acknowledged}
                onCheckedChange={(v) => setAcknowledged(v === true)}
              />
              <Label htmlFor="ack" className="text-sm font-normal">
                {t('profile.twoFactor.acknowledgement', {
                  defaultValue: 'I saved my recovery codes',
                })}
              </Label>
            </div>
            <DialogFooter>
              <Button onClick={handleDone} disabled={!acknowledged}>
                {t('profile.twoFactor.done', { defaultValue: 'Done' })}
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
    {stepUpDialog}
    </>
  )
}
