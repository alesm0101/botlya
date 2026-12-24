import { type ChangeEvent, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useDraftField } from '@/hooks/useDraftField'

export interface LinkDestination {
  type: string
  label: string
  items: { id: string; title: string; slug: string }[]
  buildUrl: (item: { id: string; slug: string }) => string
  detectUrl: (url: string) => string | null
}

interface LinkPickerProps {
  value: string
  label: string
  destinations: LinkDestination[]
  onValueChange: (url: string) => void
  onLabelChange: (label: string) => void
  /** Report every keystroke instead of committing on blur. For forms that
   *  save with an explicit button: a blur-only commit leaves that button
   *  disabled when it is clicked, so the first click does nothing. */
  commitOnChange?: boolean
}

function detectMode(url: string, destinations: LinkDestination[]): string {
  if (!url) return destinations[0]?.type ?? 'custom'
  for (const dest of destinations) {
    if (dest.detectUrl(url)) return dest.type
  }
  return 'custom'
}

function findItemId(url: string, dest: LinkDestination): string {
  const detected = dest.detectUrl(url)
  return detected ?? 'none'
}

export function LinkPicker({
  value,
  label,
  destinations,
  onValueChange,
  onLabelChange,
  commitOnChange = false,
}: LinkPickerProps) {
  const { t } = useTranslation()
  const [mode, setMode] = useState(() => detectMode(value, destinations))
  const fieldId = useId()

  // Local drafts for the two free-text inputs (custom URL + button label).
  // useDraftField holds the typed value locally, skips the upstream resync
  // while the input is focused, and commits to the parent on blur — so the
  // BE doesn't get hammered with partial schemes (e.g. "https" before "://"
  // lands → 400 from the scheme allowlist) and an optimistic-rollback
  // can't clobber the user's in-flight typing.
  const draftValueField = useDraftField(value, onValueChange)
  const draftLabelField = useDraftField(label, onLabelChange)
  const valueField = commitOnChange
    ? { value, onChange: (e: ChangeEvent<HTMLInputElement>) => onValueChange(e.target.value) }
    : draftValueField
  const labelField = commitOnChange
    ? { value: label, onChange: (e: ChangeEvent<HTMLInputElement>) => onLabelChange(e.target.value) }
    : draftLabelField

  const activeDest = destinations.find((d) => d.type === mode)

  const handleModeChange = (newMode: string | null) => {
    if (!newMode) return
    setMode(newMode)
    onValueChange('')
  }

  const handleItemSelect = (itemId: string | null) => {
    if (!activeDest || !itemId || itemId === 'none') {
      onValueChange('')
      return
    }
    const item = activeDest.items.find((i) => String(i.id) === itemId)
    if (item) {
      onValueChange(activeDest.buildUrl(item))
    }
  }

  return (
    <div className="cmp-link-picker flex flex-col gap-3 rounded-lg border border-border bg-background/50 p-3">
      <div className="flex items-center gap-2">
        <Label className="shrink-0 text-xs font-medium text-muted-foreground">
          {t('linkPicker.type', { defaultValue: 'Link type' })}
        </Label>
        <Select value={mode} onValueChange={handleModeChange}>
          <SelectTrigger className="h-7 flex-1 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {destinations.map((dest) => (
              <SelectItem key={dest.type} value={dest.type}>
                {dest.label}
              </SelectItem>
            ))}
            <SelectItem value="custom">
              {t('linkPicker.custom', { defaultValue: 'Custom URL' })}
            </SelectItem>
          </SelectContent>
        </Select>
      </div>

      {mode === 'custom' ? (
        <div className="grid gap-2">
          <Label htmlFor={`${fieldId}-url`} className="text-xs">
            {t('linkPicker.url', { defaultValue: 'URL' })}
          </Label>
          <Input
            id={`${fieldId}-url`}
            type="url"
            placeholder="https://..."
            {...valueField}
          />
        </div>
      ) : activeDest ? (
        <div className="grid gap-2">
          <Label className="text-xs">
            {t('linkPicker.select', { defaultValue: 'Select {{type}}', type: activeDest.label.toLowerCase() })}
          </Label>
          <Select
            value={findItemId(value, activeDest)}
            onValueChange={handleItemSelect}
          >
            <SelectTrigger className="w-full">
              <SelectValue placeholder={t('linkPicker.none', { defaultValue: 'None' })}>
                {(val) => {
                  if (val === 'none' || val == null) return t('linkPicker.none', { defaultValue: 'None' })
                  const found = activeDest.items.find((i) => String(i.id) === String(val))
                  return found?.title ?? t('linkPicker.none', { defaultValue: 'None' })
                }}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">{t('linkPicker.none', { defaultValue: 'None' })}</SelectItem>
              {activeDest.items.map((item) => (
                <SelectItem key={item.id} value={String(item.id)}>
                  {item.title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : null}

      <div className="grid gap-2">
        <Label htmlFor={`${fieldId}-label`} className="text-xs">
          {t('linkPicker.label', { defaultValue: 'Button text' })}
        </Label>
        <Input
          id={`${fieldId}-label`}
          placeholder={t('linkPicker.labelPlaceholder', { defaultValue: 'Learn more' })}
          {...labelField}
        />
      </div>
    </div>
  )
}
