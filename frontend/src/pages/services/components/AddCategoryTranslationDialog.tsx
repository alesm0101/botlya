import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import {
  createServiceCategoryTranslation, translateServiceCategory,
  type ServiceCategoryTranslation,
} from '@/lib/services'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  categoryId: string
  locale: string
  sourceLocale: string
  onCreated: (tr: ServiceCategoryTranslation) => void
}

export function AddCategoryTranslationDialog({
  open, onOpenChange, categoryId, locale, sourceLocale, onCreated,
}: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="cmp-add-category-translation-dialog">
        {open && (
          <DialogBody
            onClose={() => onOpenChange(false)}
            categoryId={categoryId}
            locale={locale}
            sourceLocale={sourceLocale}
            onCreated={onCreated}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

interface BodyProps {
  onClose: () => void
  categoryId: string
  locale: string
  sourceLocale: string
  onCreated: (tr: ServiceCategoryTranslation) => void
}

function DialogBody({ onClose, categoryId, locale, sourceLocale, onCreated }: BodyProps) {
  const { t } = useTranslation()
  const [name, setName] = useState('')
  const [autoTranslate, setAutoTranslate] = useState(true)
  const [submitting, setSubmitting] = useState(false)

  const submit = async () => {
    if (!autoTranslate && !name.trim()) return
    setSubmitting(true)
    try {
      const tr = autoTranslate
        ? await translateServiceCategory(categoryId, locale, false)
        : await createServiceCategoryTranslation(categoryId, { locale, name: name.trim() })
      onCreated(tr)
      toast.success(
        autoTranslate
          ? t('serviceCategories.translated', { defaultValue: 'Translation created' })
          : t('serviceCategories.translationCreated', { defaultValue: 'Translation added' }),
      )
      onClose()
    } catch (err: unknown) {
      const apiErr = err as { error?: string }
      toast.error(
        autoTranslate
          ? apiErr.error === 'translation_failed'
            ? t('serviceCategories.translateFailed', { defaultValue: 'Translation provider failed' })
            : t('serviceCategories.translateError', { defaultValue: 'Could not translate' })
          : t('serviceCategories.translationCreateError', { defaultValue: 'Could not add translation' }),
      )
    } finally {
      setSubmitting(false)
    }
  }

  const canSubmit = autoTranslate || name.trim()
  const submitLabel = submitting
    ? (autoTranslate
        ? t('serviceCategories.translating', { defaultValue: 'Translating…' })
        : t('common.saving', { defaultValue: 'Saving…' }))
    : (autoTranslate
        ? t('serviceCategories.translateAction', { defaultValue: 'Translate' })
        : t('common.add', { defaultValue: 'Add' }))

  return (
    <>
      <DialogHeader className="cmp-dialog-body">
        <DialogTitle>
          {t('serviceCategories.addLanguageWithLocale', {
            locale: locale.toUpperCase(),
            defaultValue: 'Add {{locale}} translation',
          })}
        </DialogTitle>
      </DialogHeader>
      <div className="space-y-4">
        <div className="flex items-center justify-between rounded-md border border-border p-3">
          <div className="pr-3">
            <Label className="cursor-pointer" htmlFor="auto-translate-cat-switch">
              {t('serviceCategories.autoTranslateLabel', { defaultValue: 'Auto-translate with AI' })}
            </Label>
            <p className="mt-1 text-xs text-muted-foreground">
              {t('serviceCategories.autoTranslateHint', {
                source: sourceLocale.toUpperCase(),
                defaultValue:
                  'Uses DeepL to translate from {{source}} automatically. You can review and edit afterwards.',
              })}
            </p>
          </div>
          <Switch
            id="auto-translate-cat-switch"
            checked={autoTranslate}
            onCheckedChange={setAutoTranslate}
          />
        </div>

        {!autoTranslate && (
          <div className="space-y-1.5">
            <Label>{t('serviceCategories.fields.name', { defaultValue: 'Name' })}</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </div>
        )}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          {t('common.cancel', { defaultValue: 'Cancel' })}
        </Button>
        <Button onClick={submit} disabled={submitting || !canSubmit}>
          {submitLabel}
        </Button>
      </DialogFooter>
    </>
  )
}
