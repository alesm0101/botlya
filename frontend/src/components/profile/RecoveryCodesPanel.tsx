import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { AlertTriangle, Copy, Download } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'

interface Props {
  codes: string[]
}

/** One-time recovery codes: warning, grid, download and copy. Shared by
 *  the 2FA setup modal and the staff activation page. */
export function RecoveryCodesPanel({ codes }: Props) {
  const { t } = useTranslation()

  const handleDownload = () => {
    const blob = new Blob([codes.join('\n') + '\n'], { type: 'text/plain' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'botlya-recovery-codes.txt'
    a.click()
    URL.revokeObjectURL(url)
  }

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(codes.join('\n'))
      toast.success(t('profile.twoFactor.codesCopied', { defaultValue: 'Recovery codes copied' }))
    } catch {
      toast.error(t('common.saveError', { defaultValue: 'Could not copy' }))
    }
  }

  return (
    <div className="cmp-recovery-codes-panel flex flex-col gap-4">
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
        {codes.map((c) => (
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
    </div>
  )
}
