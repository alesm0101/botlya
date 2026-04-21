import { useTranslation } from 'react-i18next'

export function PagesEmptyState() {
  const { t } = useTranslation()
  return (
    <div className="flex h-full items-center justify-center p-8 text-center">
      <div className="max-w-md">
        <h2 className="text-lg font-semibold text-foreground">
          {t('pages.selectOrCreate', { defaultValue: 'Select a page or create a new one' })}
        </h2>
        <p className="mt-2 text-sm text-muted-foreground">
          {t('pages.selectOrCreateHint', {
            defaultValue: 'Choose a page from the list or click "New page" to start.',
          })}
        </p>
      </div>
    </div>
  )
}
