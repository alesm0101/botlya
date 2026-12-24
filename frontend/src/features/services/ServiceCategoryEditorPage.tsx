import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { ChevronLeft, Pencil, Plus } from 'lucide-react'
import { MobileBreadcrumbBar } from '@/shared/components/Breadcrumb'
import { Button } from '@/shared/ui/button'
import { Skeleton } from '@/shared/ui/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/shared/ui/tabs'
import { useUrlFlag } from '@/shared/hooks/useUrlFlag'
import { canEdit } from '@/shared/lib/permissions'
import {
  getServiceCategory,
  type ServiceCategory, type ServiceCategoryTranslation,
} from '@/shared/api/services'
import { useAuthStore } from '@/shared/stores/auth'
import { useActiveWorkspace } from '@/shared/stores/workspace'
import { ServiceCategoryDialog } from './components/ServiceCategoryDialog'
import { AddCategoryTranslationDialog } from './components/AddCategoryTranslationDialog'

export function ServiceCategoryEditorPage() {
  const { t } = useTranslation()
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)
  const editAllowed = canEdit(user)
  const workspace = useActiveWorkspace()
  const defaultLocale = workspace?.default_locale ?? 'es'
  const supportedLocales = ((workspace?.supported_locales ?? []).filter(Boolean))
    .sort((a, b) => {
      if (a === defaultLocale) return -1
      if (b === defaultLocale) return 1
      return a.localeCompare(b)
    })

  const [category, setCategory] = useState<ServiceCategory | null>(null)
  const [loading, setLoading] = useState(true)
  const [activeLocale, setActiveLocale] = useState<string>(defaultLocale)
  const [addLocaleOpen, setAddLocaleOpen] = useState(false)
  const [addLocalePreset, setAddLocalePreset] = useState<string | null>(null)

  const editModal = useUrlFlag('edit')
  const [searchParams] = useSearchParams()
  const editingLocale = editModal.open ? (searchParams.get('locale') || defaultLocale) : null

  const refetch = async () => {
    if (!id) return
    setLoading(true)
    try {
      const c = await getServiceCategory(id)
      setCategory(c)
      setActiveLocale((prev) => {
        if (c.translations.some((tr) => tr.locale === prev)) return prev
        const hasDefault = c.translations.some((tr) => tr.locale === defaultLocale)
        if (hasDefault) return defaultLocale
        return c.translations[0]?.locale ?? defaultLocale
      })
    } catch {
      toast.error(t('serviceCategories.loadError', { defaultValue: 'Could not load category' }))
    } finally {
      setLoading(false)
    }
  }

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void refetch() }, [id])

  if (loading || !category) {
    return (
      <div className="cmp-service-category-editor-page space-y-3 p-4 lg:p-6">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-40 w-full" />
      </div>
    )
  }

  const translatedLocales = category.translations.map((tr) => tr.locale).toSorted((a, b) => {
    if (a === defaultLocale) return -1
    if (b === defaultLocale) return 1
    return a.localeCompare(b)
  })
  const availableToAdd = supportedLocales.filter((l) => !translatedLocales.includes(l))
  const currentTr = category.translations.find((tr) => tr.locale === activeLocale) ?? null
  const titleTr = category.translations.find((tr) => tr.locale === defaultLocale) ?? category.translations[0] ?? null

  return (
    <div className="cmp-service-category-editor-page">
      <MobileBreadcrumbBar />
      <div className="space-y-6 p-4 lg:p-6">
        <Button variant="ghost" size="sm" className="-ml-2" onClick={() => navigate('/services/categories')}>
          <ChevronLeft className="mr-1 h-4 w-4" />
          {t('serviceCategories.backToList', { defaultValue: 'Back to categories' })}
        </Button>

        <div>
          <h1 className="text-xl font-bold text-foreground truncate">
            {titleTr?.name || t('serviceCategories.title', { defaultValue: 'Category' })}
          </h1>
        </div>

        <Tabs value={activeLocale} onValueChange={setActiveLocale}>
          <div className="flex flex-wrap items-center gap-2">
            <TabsList>
              {translatedLocales.map((loc) => (
                <TabsTrigger key={loc} value={loc}>
                  {loc.toUpperCase()}
                  {loc === defaultLocale && (
                    <span className="ml-1 text-xs text-muted-foreground">★</span>
                  )}
                </TabsTrigger>
              ))}
            </TabsList>
            {editAllowed && availableToAdd.length > 0 && (
              <>
                <span className="mx-1 h-5 border-l border-border" aria-hidden />
                {availableToAdd.map((loc) => (
                  <Button
                    key={loc}
                    variant="outline"
                    size="sm"
                    className="border-dashed text-muted-foreground"
                    onClick={() => {
                      setAddLocalePreset(loc)
                      setAddLocaleOpen(true)
                    }}
                    title={t('serviceCategories.addLanguageLocale', {
                      locale: loc.toUpperCase(),
                      defaultValue: 'Add {{locale}}',
                    })}
                  >
                    <Plus className="mr-1 h-3.5 w-3.5" />
                    {loc.toUpperCase()}
                  </Button>
                ))}
              </>
            )}
          </div>
        </Tabs>

        {currentTr && (
          <CategoryTranslationPreview
            translation={currentTr}
            onEdit={() => editModal.openFlag({ locale: currentTr.locale })}
            editAllowed={editAllowed}
          />
        )}
      </div>

      {editAllowed && editModal.open && editingLocale && (
        <ServiceCategoryDialog
          open
          onClose={() => editModal.closeFlag(['locale'])}
          mode={{ kind: 'edit', category, targetLocale: editingLocale }}
          defaultLocale={defaultLocale}
          onSaved={refetch}
        />
      )}

      <AddCategoryTranslationDialog
        open={editAllowed && addLocaleOpen}
        onOpenChange={(open) => {
          setAddLocaleOpen(open)
          if (!open) setAddLocalePreset(null)
        }}
        categoryId={category.id}
        locale={addLocalePreset ?? availableToAdd[0] ?? ''}
        sourceLocale={defaultLocale}
        onCreated={(newTr) => {
          setCategory((prev) => prev && {
            ...prev,
            translations: [...prev.translations, newTr],
          })
          setActiveLocale(newTr.locale)
        }}
      />
    </div>
  )
}

function CategoryTranslationPreview({
  translation, onEdit, editAllowed,
}: {
  translation: ServiceCategoryTranslation
  onEdit: () => void
  editAllowed: boolean
}) {
  const { t } = useTranslation()
  const emptyLabel = t('common.empty', { defaultValue: '(empty)' })
  const row = (label: string, value: string, mono = false) => (
    <div className="space-y-1">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
      {value ? (
        <p className={mono ? 'font-mono text-sm text-foreground' : 'text-sm text-foreground'}>
          {mono ? `/${value}` : value}
        </p>
      ) : (
        <p className="text-sm italic text-muted-foreground/70">{emptyLabel}</p>
      )}
    </div>
  )

  return (
    <div className="cmp-category-translation-preview space-y-5 rounded-lg border border-border bg-card p-6">
      <div className="flex items-center justify-between gap-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {translation.locale.toUpperCase()}
        </p>
        {editAllowed && (
          <Button size="sm" onClick={onEdit}>
            <Pencil className="mr-1 h-4 w-4" />
            {t('serviceCategories.editTranslationAction', { defaultValue: 'Edit translation' })}
          </Button>
        )}
      </div>
      <div className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2">
        {row(t('serviceCategories.fields.name', { defaultValue: 'Name' }), translation.name)}
        {row('Slug', translation.slug, true)}
      </div>
    </div>
  )
}
