import { useTranslation } from 'react-i18next'
import { Pencil } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import type { Page } from '@/lib/pages'

interface Props {
  page: Page
  canEdit: boolean
  onEdit: () => void
}

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <span className="text-sm text-foreground">{value || '—'}</span>
    </div>
  )
}

export function PagePreview({ page, canEdit, onEdit }: Props) {
  const { t } = useTranslation()

  return (
    <div className="flex flex-col gap-5 rounded-2xl bg-card p-6 border border-border">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-foreground">
            {t('pages.editor.metadata')}
          </h2>
          {canEdit && (
            <Button size="sm" variant="outline" onClick={onEdit}>
              <Pencil className="h-4 w-4" />
              {t('pages.preview.edit')}
            </Button>
          )}
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <Field label={t('pages.fields.title')} value={page.title} />
          <Field
            label={t('pages.fields.slugPreview')}
            value={<span className="font-mono text-xs">/{page.slug}</span>}
          />
          <Field label={t('pages.fields.subtitle')} value={page.subtitle} />
          <Field
            label={t('pages.fields.parent')}
            value={page.parent != null ? `ID ${page.parent}` : t('pages.fields.noParent')}
          />
          <Field label={t('pages.fields.order')} value={String(page.order)} />
          <Field
            label={t('pages.fields.active')}
            value={
              <Badge variant={page.status === 'active' ? 'default' : 'secondary'}>
                {page.status === 'active' ? t('pages.preview.active') : t('pages.preview.inactive')}
              </Badge>
            }
          />
        </div>

        {(page.meta_title || page.meta_description) && (
          <div className="flex flex-col gap-3 rounded-xl bg-background p-4">
            <h3 className="text-sm font-semibold text-foreground">{t('pages.editor.seo')}</h3>
            <div className="grid gap-3">
              {page.meta_title && (
                <Field label={t('pages.fields.metaTitle')} value={page.meta_title} />
              )}
              {page.meta_description && (
                <Field label={t('pages.fields.metaDescription')} value={page.meta_description} />
              )}
            </div>
          </div>
        )}

        <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-muted-foreground">
          <span>{t('pages.fields.createdAt')}: {new Date(page.created_at).toLocaleString()}</span>
          <span>{t('pages.fields.updatedAt')}: {new Date(page.updated_at).toLocaleString()}</span>
        </div>
    </div>
  )
}
