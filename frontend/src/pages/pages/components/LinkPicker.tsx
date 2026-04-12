import { useState } from 'react'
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
import { usePagesContext } from '../pages-context'

interface Props {
  /** Current URL value (could be /pages/slug or an external URL). */
  value: string
  /** Current link label (button text). */
  label: string
  /** Called when URL changes. */
  onValueChange: (url: string) => void
  /** Called when label changes. */
  onLabelChange: (label: string) => void
}

type LinkMode = 'page' | 'custom'

function detectMode(url: string): LinkMode {
  if (!url || url.startsWith('/pages/')) return 'page'
  return 'custom'
}

function pageIdFromUrl(url: string): string {
  const match = url.match(/^\/pages\/(\d+)/)
  return match ? match[1] : 'none'
}

export function LinkPicker({ value, label, onValueChange, onLabelChange }: Props) {
  const { t } = useTranslation()
  const { pages } = usePagesContext()
  const [mode, setMode] = useState<LinkMode>(() => detectMode(value))

  const handleModeChange = (newMode: string | null) => {
    if (!newMode) return
    const m = newMode as LinkMode
    setMode(m)
    if (m === 'page') {
      onValueChange('')
    } else {
      onValueChange(value.startsWith('/pages/') ? '' : value)
    }
  }

  const handlePageSelect = (pageId: string | null) => {
    if (!pageId || pageId === 'none') {
      onValueChange('')
    } else {
      onValueChange(`/pages/${pageId}`)
    }
  }

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-slate-50/50 p-3">
      <div className="flex items-center gap-2">
        <Label className="shrink-0 text-xs font-medium text-slate-600">
          {t('pages.blocks.fields.linkType')}
        </Label>
        <Select value={mode} onValueChange={handleModeChange}>
          <SelectTrigger className="h-7 flex-1 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="page">{t('pages.blocks.fields.linkPage')}</SelectItem>
            <SelectItem value="custom">{t('pages.blocks.fields.linkCustom')}</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {mode === 'page' ? (
        <div className="grid gap-2">
          <Label htmlFor="link-page" className="text-xs">
            {t('pages.blocks.fields.linkSelectPage')}
          </Label>
          <Select value={pageIdFromUrl(value)} onValueChange={handlePageSelect}>
            <SelectTrigger className="w-full">
              <SelectValue placeholder={t('pages.blocks.fields.linkSelectPlaceholder')}>
                {(val) => {
                  if (val === 'none' || val == null) return t('pages.blocks.fields.linkSelectPlaceholder')
                  const found = pages.find((p) => String(p.id) === String(val))
                  return found?.title ?? t('pages.blocks.fields.linkSelectPlaceholder')
                }}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">{t('pages.blocks.fields.linkNone')}</SelectItem>
              {pages.map((p) => (
                <SelectItem key={p.id} value={String(p.id)}>
                  {p.title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : (
        <div className="grid gap-2">
          <Label htmlFor="link-url" className="text-xs">
            {t('pages.blocks.fields.linkUrl')}
          </Label>
          <Input
            id="link-url"
            type="url"
            placeholder="https://..."
            value={value}
            onChange={(e) => onValueChange(e.target.value)}
          />
        </div>
      )}

      <div className="grid gap-2">
        <Label htmlFor="link-label" className="text-xs">
          {t('pages.blocks.fields.linkLabel')}
        </Label>
        <Input
          id="link-label"
          placeholder={t('pages.blocks.fields.linkLabelPlaceholder')}
          value={label}
          onChange={(e) => onLabelChange(e.target.value)}
        />
      </div>
    </div>
  )
}
