import { useEffect, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { AlertTriangle, Copy, Download, Loader2 } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  confirmTwoFactor,
  setupTwoFactor,
  type ConfirmResponse,
  type SetupResponse,
} from '@/lib/twoFactor'

type Step = 'qr' | 'codes' | 'done'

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

export function Setup2FAModal({ open, onClose, setupToken, onCompleted, api = DEFAULT_API, onTenantInactive }: Props) {
  const { t } = useTranslation()
  const [step, setStep] = useState<Step>('qr')
  const [otpauthUri, setOtpauthUri] = useState<string | null>(null)
  const [code, setCode] = useState('')
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([])
  const [confirmResponse, setConfirmResponse] = useState<ConfirmResponse | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [acknowledged, setAcknowledged] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) {
      setStep('qr')
      setOtpauthUri(null)
      setCode('')
      setRecoveryCodes([])
      setConfirmResponse(null)
      setAcknowledged(false)
      setError(null)
      return
    }
    let cancelled = false
    api.setup(setupToken)
      .then((res) => { if (!cancelled) setOtpauthUri(res.otpauth_uri) })
      .catch(() => { if (!cancelled) setError(t('profile.twoFactor.setupError', { defaultValue: 'Could not start setup' })) })
    return () => { cancelled = true }
  }, [open, setupToken, t, api])

  const handleConfirm = async () => {
    setSubmitting(true)
    setError(null)
    try {
      const res: ConfirmResponse = await api.confirm(code, setupToken)
      setRecoveryCodes(res.recovery_codes)
      setConfirmResponse(res)
      setStep('codes')
    } catch (err: unknown) {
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
      // The BE uses `code` ambiguously: for TOTP-step errors it's the
      // human "Invalid code. Try again." (the form field is also
      // named `code`); for other paths it's a machine identifier.
      // We prefer `detail` whenever it's present so machine codes
      // never reach the UI raw. The legacy bad-TOTP path emits only
      // `code` (no detail), so the fallback still works there.
      setError(apiError.detail ?? apiError.code ?? t('profile.twoFactor.invalidCode', { defaultValue: 'Invalid code' }))
    } finally {
      setSubmitting(false)
    }
  }

  const handleDownload = () => {
    const blob = new Blob([recoveryCodes.join('\n') + '\n'], { type: 'text/plain' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'botlya-recovery-codes.txt'
    a.click()
    URL.revokeObjectURL(url)
  }

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(recoveryCodes.join('\n'))
      toast.success(t('profile.twoFactor.codesCopied', { defaultValue: 'Recovery codes copied' }))
    } catch {
      toast.error(t('common.saveError', { defaultValue: 'Could not copy' }))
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
    <Dialog open={open} onOpenChange={(v) => { if (!v && step !== 'codes') onClose() }}>
      <DialogContent className="cmp-setup-2fa-modal sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {step === 'codes'
              ? t('profile.twoFactor.saveCodesTitle', { defaultValue: 'Save your recovery codes' })
              : t('profile.twoFactor.setupTitle', { defaultValue: 'Set up two-factor authentication' })}
          </DialogTitle>
          <DialogDescription className="sr-only">
            {step === 'codes'
              ? t('profile.twoFactor.saveCodesDescription', {
                defaultValue: 'Save your one-time recovery codes before closing.',
              })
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
            <div>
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

        {step === 'codes' && (
          <div className="flex flex-col gap-4">
            <Alert variant="destructive">
              <AlertTriangle className="h-4 w-4" />
              <AlertTitle>
                {t('profile.twoFactor.codesAlertTitle', { defaultValue: 'Save these codes now' })}
              </AlertTitle>
              <AlertDescription>
                {t('profile.twoFactor.codesAlertBody', {
                  defaultValue: 'These are your only way back in if you lose your phone. They will not be shown again.',
                })}
              </AlertDescription>
            </Alert>
            <div className="grid grid-cols-2 gap-2 rounded-lg border border-border bg-muted p-4 font-mono text-sm">
              {recoveryCodes.map((c) => (
                <div key={c} className="text-foreground">{c}</div>
              ))}
            </div>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={handleDownload}>
                <Download className="mr-1 h-4 w-4" />
                {t('profile.twoFactor.downloadCodes', { defaultValue: 'Download .txt' })}
              </Button>
              <Button variant="outline" size="sm" onClick={handleCopy}>
                <Copy className="mr-1 h-4 w-4" />
                {t('profile.twoFactor.copyCodes', { defaultValue: 'Copy' })}
              </Button>
            </div>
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
  )
}
