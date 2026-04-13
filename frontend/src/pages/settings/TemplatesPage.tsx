import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { Layers, Package, Plus, ShoppingBag } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { MobileBreadcrumbBar } from '@/components/layout/Breadcrumb'
import {
  createTemplate,
  listTemplates,
  type PageTemplate,
  type TemplateEntityType,
} from '@/lib/templates'
import { canEdit } from '@/lib/permissions'
import { useAuthStore } from '@/stores/auth'

const ENTITY_ICONS: Record<TemplateEntityType, typeof Package> = {
  product: Package,
  category: ShoppingBag,
}

export function TemplatesPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)
  const editAllowed = canEdit(user)

  const [templates, setTemplates] = useState<PageTemplate[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)

  useEffect(() => {
    listTemplates()
      .then(setTemplates)
      .catch((err: { detail?: string }) => setError(err.detail ?? 'Could not load templates'))
      .finally(() => setLoading(false))
  }, [])

  const existingTypes = new Set(templates.map((t) => t.entity_type))

  const handleCreate = async (entityType: TemplateEntityType) => {
    setCreating(true)
    try {
      const name = entityType === 'product'
        ? t('templates.defaults.productName')
        : t('templates.defaults.categoryName')
      const created = await createTemplate({ name, entity_type: entityType })
      toast.success(t('templates.toasts.created'))
      navigate(`/products/templates/${created.id}`)
    } catch (err: unknown) {
      const apiError = err as { detail?: string }
      toast.error(apiError.detail ?? t('templates.errors.save'))
    } finally {
      setCreating(false)
    }
  }

  return (
    <div>
      <MobileBreadcrumbBar />
      <div className="flex flex-col gap-4 p-6 lg:p-8">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">{t('templates.title')}</h1>
          <p className="text-sm text-slate-500">{t('templates.subtitle')}</p>
        </div>

        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {loading ? (
          <div className="flex flex-col gap-3">
            <Skeleton className="h-20 w-full rounded-2xl" />
            <Skeleton className="h-20 w-full rounded-2xl" />
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {templates.map((tmpl) => {
              const Icon = ENTITY_ICONS[tmpl.entity_type]
              return (
                <button
                  key={tmpl.id}
                  onClick={() => navigate(`/products/templates/${tmpl.id}`)}
                  className="flex items-center gap-4 rounded-2xl bg-white p-5 text-left ring-1 ring-slate-200 transition-colors hover:bg-slate-50"
                >
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-indigo-50 text-indigo-500">
                    <Icon className="h-6 w-6" />
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-slate-900">{tmpl.name}</span>
                      <Badge variant="secondary">{t(`templates.entityTypes.${tmpl.entity_type}`)}</Badge>
                      {!tmpl.active && (
                        <Badge variant="outline" className="text-slate-400">{t('templates.inactive')}</Badge>
                      )}
                    </div>
                    <p className="text-xs text-slate-500">
                      {tmpl.blocks.length} {t('templates.blocksCount')}
                    </p>
                  </div>
                </button>
              )
            })}

            {/* Empty state + create buttons */}
            {templates.length === 0 && (
              <div className="flex flex-col items-center gap-6 rounded-lg border border-dashed border-slate-200 py-12 text-center">
                <Layers className="h-10 w-10 text-slate-300" />
                <p className="text-sm text-slate-500">{t('templates.empty')}</p>
                {editAllowed && (
                  <div className="flex flex-col gap-2 sm:flex-row">
                    {!existingTypes.has('product') && (
                      <Button onClick={() => handleCreate('product')} disabled={creating}>
                        <Plus className="h-4 w-4" />
                        {t('templates.createProduct')}
                      </Button>
                    )}
                    {!existingTypes.has('category') && (
                      <Button onClick={() => handleCreate('category')} disabled={creating}>
                        <Plus className="h-4 w-4" />
                        {t('templates.createCategory')}
                      </Button>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Create buttons when some templates exist but not all */}
            {templates.length > 0 && editAllowed && (existingTypes.size < 2) && (
              <div className="flex flex-wrap gap-3">
                {!existingTypes.has('product') && (
                  <Button onClick={() => handleCreate('product')} disabled={creating}>
                    <Plus className="h-4 w-4" />
                    {t('templates.createProduct')}
                  </Button>
                )}
                {!existingTypes.has('category') && (
                  <Button onClick={() => handleCreate('category')} disabled={creating}>
                    <Plus className="h-4 w-4" />
                    {t('templates.createCategory')}
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
