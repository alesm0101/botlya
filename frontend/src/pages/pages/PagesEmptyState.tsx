import { useTranslation } from 'react-i18next'
import { FileText } from 'lucide-react'

/** Shown on desktop at /pages when no specific page is selected. */
export function PagesEmptyState() {
  const { t } = useTranslation()

  return (
    <div className="flex h-full items-center justify-center rounded-2xl bg-white p-6 ring-1 ring-slate-200">
      <div className="flex flex-col items-center gap-3 text-center">
        <FileText className="h-12 w-12 text-slate-300" />
        <p className="text-sm text-slate-500">{t('pages.editor.selectPrompt')}</p>
      </div>
    </div>
  )
}
