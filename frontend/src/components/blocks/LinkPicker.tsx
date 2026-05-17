import { useEffect, useRef, useState } from 'react'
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
}: LinkPickerProps) {
  const { t } = useTranslation()
  const [mode, setMode] = useState(() => detectMode(value, destinations))

  // Local drafts for the two free-text inputs (custom URL + button label).
  // Committing only on blur prevents per-keystroke callbacks that:
  //   - storm the BE with intermediate partial values (e.g. "https" before
  //     ":" lands → 400 from the scheme allowlist)
  //   - clobber the user's typing if the parent rolls back optimistic state
  //     on those 400s and re-feeds the value prop mid-keystroke.
  // The focus-guarded resync mirrors the pattern in GalleryImageRow:
  // skip the upstream sync while the user is actively typing.
  const [draftValue, setDraftValue] = useState(value)
  const [draftLabel, setDraftLabel] = useState(label)
  const valueRef = useRef<HTMLInputElement>(null)
  const labelRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (valueRef.current && document.activeElement === valueRef.current) return
    setDraftValue(value)
  }, [value])
  useEffect(() => {
    if (labelRef.current && document.activeElement === labelRef.current) return
    setDraftLabel(label)
  }, [label])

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
    <div className="flex flex-col gap-3 rounded-lg border border-border bg-background/50 p-3">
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
          <Label className="text-xs">
            {t('linkPicker.url', { defaultValue: 'URL' })}
          </Label>
          <Input
            ref={valueRef}
            type="url"
            placeholder="https://..."
            value={draftValue}
            onChange={(e) => setDraftValue(e.target.value)}
            onBlur={() => {
              if (draftValue !== value) onValueChange(draftValue)
            }}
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
        <Label className="text-xs">
          {t('linkPicker.label', { defaultValue: 'Button text' })}
        </Label>
        <Input
          ref={labelRef}
          placeholder={t('linkPicker.labelPlaceholder', { defaultValue: 'Learn more' })}
          value={draftLabel}
          onChange={(e) => setDraftLabel(e.target.value)}
          onBlur={() => {
            if (draftLabel !== label) onLabelChange(draftLabel)
          }}
        />
      </div>
    </div>
  )
}
