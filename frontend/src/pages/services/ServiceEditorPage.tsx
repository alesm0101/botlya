import { useEffect, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import * as z from 'zod'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'
import { AlertTriangle, ChevronLeft, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { MobileBreadcrumbBar } from '@/components/layout/Breadcrumb'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import {
  Form, FormControl, FormField, FormItem, FormLabel, FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { useUrlFlag } from '@/hooks/useUrlFlag'
import { useUrlModal } from '@/hooks/useUrlModal'
import { canDelete, canEdit } from '@/lib/permissions'
import { cn, slugify } from '@/lib/utils'
import {
  createServiceTranslation, getService, listServiceCategories,
  translateService, updateServiceTranslation,
  deleteServiceTranslation, listServiceTranslationsTrash, restoreServiceTranslation,
  type Service, type ServiceCategory, type ServiceTranslation,
} from '@/lib/services'
import { TranslationTrashSection } from '@/components/translations/TranslationTrashSection'
import { useAuthStore } from '@/stores/auth'
import { useActiveWorkspace } from '@/stores/workspace'
import { ServiceDialog } from './components/ServiceDialog'

function categoryName(c: ServiceCategory, defaultLocale: string): string {
  const preferred = c.translations.find((t) => t.locale === defaultLocale)
  return preferred?.name ?? c.translations[0]?.name ?? '(untitled)'
}

function formatPrice(s: Service): string | null {
  if (!s.price_type) return null
  if (s.price_type === 'free') return 'Free'
  if (s.price_type === 'fixed') return s.price ? `$${s.price}` : null
  if (s.price_type === 'from') return s.price ? `From $${s.price}` : null
  if (s.price_type === 'range') return s.price && s.price_max ? `$${s.price} – $${s.price_max}` : null
  return null
}

const translationSchema = z.object({
  name: z.string().min(1).max(255),
  slug: z.string().regex(/^[a-z0-9-]*$/, 'Only lowercase letters, numbers and hyphens').max(255),
  subtitle: z.string().max(255).optional().or(z.literal('')),
  short_description: z.string().max(300).optional().or(z.literal('')),
  description: z.string().optional().or(z.literal('')),
})
type TranslationValues = z.infer<typeof translationSchema>

export function ServiceEditorPage() {
  const { t } = useTranslation()
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)
  const editAllowed = canEdit(user)
  const deleteAllowed = canDelete(user)
  const workspace = useActiveWorkspace()
  const defaultLocale = workspace?.default_locale ?? 'es'
  const supportedLocales = ((workspace?.supported_locales ?? []).filter(Boolean) as string[])
    .sort((a, b) => {
      if (a === defaultLocale) return -1
      if (b === defaultLocale) return 1
      return a.localeCompare(b)
    })

  const [service, setService] = useState<Service | null>(null)
  const [categories, setCategories] = useState<ServiceCategory[]>([])
  const [loading, setLoading] = useState(true)
  const [activeLocale, setActiveLocale] = useState<string>(defaultLocale)
  const [addLocaleOpen, setAddLocaleOpen] = useState(false)
  const [addLocalePreset, setAddLocalePreset] = useState<string | null>(null)
  const [trashRefreshKey, setTrashRefreshKey] = useState(0)

  const editModal = useUrlFlag('edit')
  const editTranslationModal = useUrlModal('edit-service-translation')

  const refetch = async () => {
    if (!id) return
    setLoading(true)
    try {
      const [s, cats] = await Promise.all([getService(id), listServiceCategories()])
      setService(s)
      setCategories(cats)
      setActiveLocale((prev) => {
        if (s.translations.some((tr) => tr.locale === prev)) return prev
        const hasDefault = s.translations.some((tr) => tr.locale === defaultLocale)
        if (hasDefault) return defaultLocale
        return s.translations[0]?.locale ?? defaultLocale
      })
    } catch {
      toast.error(t('services.errors.load', { defaultValue: 'Could not load service' }))
    } finally {
      setLoading(false)
    }
  }

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void refetch() }, [id])

  if (loading || !service) {
    return (
      <div className="cmp-service-editor-page space-y-3 p-4 lg:p-6">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-80 w-full" />
      </div>
    )
  }

  const translatedLocales = service.translations.map((tr) => tr.locale).toSorted((a, b) => {
    if (a === defaultLocale) return -1
    if (b === defaultLocale) return 1
    return a.localeCompare(b)
  })
  const availableToAdd = supportedLocales.filter((l) => !translatedLocales.includes(l))
  const currentTr = service.translations.find((tr) => tr.locale === activeLocale) ?? null
  const defaultTr = service.translations.find((tr) => tr.locale === defaultLocale) ?? null
  const cat = service.category ? categories.find((c) => c.id === service.category) : null
  const price = formatPrice(service)

  return (
    <div className="cmp-service-editor-page">
      <MobileBreadcrumbBar />
      <div className="space-y-6 p-4 lg:p-6">
        <Button variant="ghost" size="sm" className="-ml-2" onClick={() => navigate('/services')}>
          <ChevronLeft className="mr-1 h-4 w-4" />
          {t('services.backToList', { defaultValue: 'Back to services' })}
        </Button>

        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl font-bold text-foreground truncate">
              {currentTr?.name || t('services.editor.editTitle', { defaultValue: 'Service' })}
            </h1>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <Badge variant={service.status === 'active' ? 'default' : 'secondary'} className="capitalize">
                {t(`services.status.${service.status}`, { defaultValue: service.status })}
              </Badge>
              {cat && <span>{categoryName(cat, defaultLocale)}</span>}
              {price && <span>· {price}</span>}
              {service.duration_minutes != null && <span>· {service.duration_minutes} min</span>}
            </div>
          </div>
          {editAllowed && (
            <Button onClick={() => editModal.openFlag()}>
              <Pencil className="mr-1 h-4 w-4" />
              {t('services.editor.editTitle', { defaultValue: 'Edit service' })}
            </Button>
          )}
        </div>

        <Tabs value={activeLocale} onValueChange={setActiveLocale}>
          <div className="flex flex-wrap items-center gap-2">
            <TabsList>
              {translatedLocales.map((loc) => {
                const trStatus = service.translations.find((tr) => tr.locale === loc)?.translation_status
                return (
                  <TabsTrigger key={loc} value={loc} className={trStatus !== 'published' ? 'opacity-60' : ''}>
                    {loc.toUpperCase()}
                    {loc === defaultLocale && (
                      <span className="ml-1 text-xs text-muted-foreground">★</span>
                    )}
                    {trStatus === 'draft' && <span className="ml-1 text-xs">•</span>}
                    {trStatus === 'stale' && <span className="ml-1 text-xs text-amber-500">⚠</span>}
                  </TabsTrigger>
                )
              })}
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
                    title={t('services.addLanguageLocale', {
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
          <TranslationPreview
            translation={currentTr}
            canEdit={editAllowed}
            canDelete={deleteAllowed && currentTr.locale !== defaultLocale}
            onEdit={() => editTranslationModal.openModal({ modalId: activeLocale })}
            onDelete={async () => {
              try {
                await deleteServiceTranslation(service.id, currentTr.locale)
                // Derive from the render snapshot — updaters must stay pure.
                const remaining = service.translations.filter((tr) => tr.id !== currentTr.id)
                setService((prev) => prev && {
                  ...prev,
                  translations: prev.translations.filter((tr) => tr.id !== currentTr.id),
                })
                setActiveLocale(
                  remaining.some((tr) => tr.locale === defaultLocale)
                    ? defaultLocale
                    : (remaining[0]?.locale ?? defaultLocale),
                )
                setTrashRefreshKey((k) => k + 1)
                toast.success(
                  t('translations.deleted', {
                    locale: currentTr.locale.toUpperCase(),
                    defaultValue: '{{locale}} translation moved to deleted translations',
                  }),
                )
              } catch {
                toast.error(t('translations.deleteError', { defaultValue: 'Could not delete translation' }))
              }
            }}
            onToggleStatus={async (next) => {
              try {
                const updated = await updateServiceTranslation(service.id, currentTr.locale, {
                  translation_status: next,
                })
                setService((prev) => prev && {
                  ...prev,
                  translations: prev.translations.map((tr) => (tr.id === updated.id ? updated : tr)),
                })
                toast.success(
                  next === 'published'
                    ? t('services.published', { defaultValue: 'Translation published' })
                    : t('services.unpublished', { defaultValue: 'Translation unpublished' }),
                )
              } catch {
                toast.error(t('common.saveError', { defaultValue: 'Could not save' }))
              }
            }}
          />
        )}

        <TranslationTrashSection
          refreshKey={trashRefreshKey}
          canRestore={deleteAllowed}
          load={async () => {
            const trashed = await listServiceTranslationsTrash(service.id)
            return trashed.map((tr) => ({ id: tr.id, locale: tr.locale, title: tr.name }))
          }}
          restore={async (locale, override) => {
            await restoreServiceTranslation(service.id, locale, override)
          }}
          onRestored={async (locale) => {
            if (!id) return
            const fresh = await getService(id)
            setService(fresh)
            setActiveLocale(locale)
          }}
        />

        <p className="text-xs text-muted-foreground">
          {t('services.blocksComingSoon', {
            defaultValue: 'Block-based landing page editor will be added in a follow-up.',
          })}
        </p>
      </div>

      {editAllowed && editModal.open && defaultTr && (
        <ServiceDialog
          open
          onClose={async () => { editModal.closeFlag(); await refetch() }}
          mode={{ kind: 'edit', service, defaultTranslation: defaultTr }}
          defaultLocale={defaultLocale}
          categories={categories}
          onSaved={refetch}
        />
      )}

      {editAllowed && editTranslationModal.open && currentTr && editTranslationModal.modalId === currentTr.locale && (
        <EditServiceTranslationDialog
          onClose={editTranslationModal.closeModal}
          service={service}
          translation={currentTr}
          onSaved={async (next) => {
            setService((prev) => prev && {
              ...prev,
              translations: prev.translations.map((tr) => (tr.id === next.id ? next : tr)),
            })
            // Editing the source locale may have flipped published siblings to
            // stale via backend signal — refetch so the UI reflects it.
            if (next.locale === defaultLocale && id) {
              const fresh = await getService(id)
              setService(fresh)
            }
          }}
        />
      )}

      <AddServiceTranslationDialog
        open={editAllowed && addLocaleOpen}
        onOpenChange={(open) => {
          setAddLocaleOpen(open)
          if (!open) setAddLocalePreset(null)
        }}
        availableLocales={availableToAdd}
        initialLocale={addLocalePreset}
        sourceLocale={defaultLocale}
        serviceId={service.id}
        onCreated={(newTr) => {
          setService((prev) => prev && {
            ...prev,
            translations: [...prev.translations, newTr],
          })
          setActiveLocale(newTr.locale)
        }}
        onTranslated={async () => {
          if (!id) return
          const fresh = await getService(id)
          setService(fresh)
          const last = fresh.translations[fresh.translations.length - 1]
          if (last) setActiveLocale(last.locale)
        }}
      />
    </div>
  )
}

function TranslationPreview({
  translation, canEdit, canDelete, onEdit, onDelete, onToggleStatus,
}: {
  translation: ServiceTranslation
  canEdit: boolean
  /** Admin + non-default locale only — the default translation is protected. */
  canDelete: boolean
  onEdit: () => void
  onDelete: () => Promise<void> | void
  onToggleStatus: (next: 'draft' | 'published') => Promise<void> | void
}) {
  const { t } = useTranslation()
  const [confirmUnpublishOpen, setConfirmUnpublishOpen] = useState(false)
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false)
  const isPublished = translation.translation_status === 'published'
  const isStale = translation.translation_status === 'stale'
  const emptyLabel = t('common.empty', { defaultValue: '(empty)' })
  const row = (label: string, value: string, opts?: { multiline?: boolean; colSpan?: 1 | 2 }) => (
    <div className={cn('space-y-1', opts?.colSpan === 2 && 'sm:col-span-2')}>
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
      {value ? (
        <p className={opts?.multiline ? 'whitespace-pre-wrap text-sm text-foreground' : 'text-sm text-foreground'}>
          {value}
        </p>
      ) : (
        <p className="text-sm italic text-muted-foreground/70">{emptyLabel}</p>
      )}
    </div>
  )

  return (
    <div className="cmp-translation-preview space-y-5 rounded-lg border border-border bg-card p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {translation.locale.toUpperCase()}
          </p>
          <Badge variant={isPublished ? 'default' : 'secondary'} className="capitalize">
            {t(`services.translationStatus.${translation.translation_status}`, {
              defaultValue: translation.translation_status,
            })}
          </Badge>
        </div>
        {canEdit && (
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                if (isPublished) setConfirmUnpublishOpen(true)
                else void onToggleStatus('published')
              }}
            >
              {isPublished
                ? t('services.unpublishTranslation', { defaultValue: 'Unpublish' })
                : t('services.publishTranslation', { defaultValue: 'Publish' })}
            </Button>
            <Button size="sm" onClick={onEdit}>
              <Pencil className="mr-1 h-4 w-4" />
              {t('services.editor.editTranslation', { defaultValue: 'Edit translation' })}
            </Button>
            {canDelete && (
              <Button
                size="sm"
                variant="ghost"
                className="text-destructive hover:text-destructive"
                onClick={() => setConfirmDeleteOpen(true)}
                aria-label={t('translations.delete', { defaultValue: 'Delete translation' })}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            )}
          </div>
        )}
      </div>
      {isStale && (
        <Alert className="border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300">
          <AlertTitle>{t('services.staleBannerTitle', { defaultValue: 'Out of date' })}</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3 text-amber-700/90 dark:text-amber-300/90">
            <span>
              {t('services.staleBannerDescription', {
                defaultValue:
                  'The source translation has changed since this one was published. Review the content and mark it as up to date.',
              })}
            </span>
            {canEdit && (
              <Button size="sm" variant="outline" onClick={() => void onToggleStatus('published')}>
                {t('services.markUpToDate', { defaultValue: 'Mark as up to date' })}
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}
      <div className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2">
        {row(t('services.fields.name', { defaultValue: 'Name' }), translation.name)}
        {row(t('services.fields.subtitle', { defaultValue: 'Subtitle' }), translation.subtitle)}
        {row(
          t('services.fields.shortDescription', { defaultValue: 'Short description' }),
          translation.short_description,
          { colSpan: 2 },
        )}
        {row(
          t('services.fields.description', { defaultValue: 'Description' }),
          translation.description,
          { multiline: true, colSpan: 2 },
        )}
      </div>

      <AlertDialog open={confirmDeleteOpen} onOpenChange={setConfirmDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('translations.confirmDeleteTitle', {
                locale: translation.locale.toUpperCase(),
                defaultValue: 'Delete {{locale}} translation?',
              })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('translations.confirmDeleteDescription', {
                defaultValue:
                  'The translation moves to deleted translations and disappears from the public site. You can restore it later.',
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel', { defaultValue: 'Cancel' })}</AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                setConfirmDeleteOpen(false)
                await onDelete()
              }}
            >
              {t('common.delete', { defaultValue: 'Delete' })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmUnpublishOpen} onOpenChange={setConfirmUnpublishOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('services.unpublishTranslationTitle', {
                locale: translation.locale.toUpperCase(),
                defaultValue: 'Unpublish {{locale}} translation?',
              })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('services.unpublishTranslationDescription', {
                defaultValue:
                  'This translation will be hidden from the public site. The service stays active in other published languages.',
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel', { defaultValue: 'Cancel' })}</AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                setConfirmUnpublishOpen(false)
                await onToggleStatus('draft')
              }}
            >
              {t('services.unpublishTranslation', { defaultValue: 'Unpublish' })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function EditServiceTranslationDialog({
  onClose, service, translation, onSaved,
}: {
  onClose: () => void
  service: Service
  translation: ServiceTranslation
  onSaved: (tr: ServiceTranslation) => void
}) {
  const { t } = useTranslation()
  const [pendingValues, setPendingValues] = useState<TranslationValues | null>(null)
  const [discardOpen, setDiscardOpen] = useState(false)

  const form = useForm<TranslationValues>({
    resolver: zodResolver(translationSchema),
    defaultValues: {
      name: translation.name,
      slug: translation.slug,
      subtitle: translation.subtitle,
      short_description: translation.short_description,
      description: translation.description,
    },
  })

  const watchedSlug = useWatch({ control: form.control, name: 'slug' })
  const slugChanged = watchedSlug !== translation.slug

  const persist = async (values: TranslationValues) => {
    try {
      const payload = translation.translation_status === 'stale'
        ? { ...values, translation_status: 'published' as const }
        : values
      const next = await updateServiceTranslation(service.id, translation.locale, payload)
      onSaved(next)
      toast.success(t('common.saved', { defaultValue: 'Saved' }))
      onClose()
    } catch (err: unknown) {
      const apiErr = err as { slug?: string[]; detail?: string }
      toast.error(apiErr.slug?.[0] ?? apiErr.detail ?? t('common.saveError', { defaultValue: 'Could not save' }))
    }
  }

  const onSubmit = async (values: TranslationValues) => {
    if (values.slug !== translation.slug) {
      setPendingValues(values)
      return
    }
    await persist(values)
  }

  const handleDialogOpenChange = (open: boolean) => {
    if (open) return
    if (form.formState.isDirty) setDiscardOpen(true)
    else onClose()
  }

  return (
    <Dialog open onOpenChange={handleDialogOpenChange}>
      <DialogContent className="cmp-edit-service-translation-dialog sm:max-w-lg flex flex-col max-h-[90vh] gap-0 p-0">
        <DialogHeader className="shrink-0 p-4 pb-3 border-b">
          <DialogTitle>
            {t('services.editor.editTranslation', { defaultValue: 'Edit translation' })}
            {' — '}{translation.locale.toUpperCase()}
          </DialogTitle>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col min-h-0 flex-1">
            <div className="flex-1 min-h-0 overflow-y-auto px-4 pt-5 pb-4 space-y-2.5">
              <FormField
                control={form.control} name="name"
                render={({ field }) => (
                  <FormItem className="space-y-1.5">
                    <FormLabel>{t('services.fields.name', { defaultValue: 'Name' })}</FormLabel>
                    <FormControl><Input {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control} name="slug"
                render={({ field }) => (
                  <FormItem className="space-y-1.5">
                    <FormLabel>Slug</FormLabel>
                    <div className="flex gap-2">
                      <FormControl>
                        <Input className="font-mono text-sm" placeholder="auto-from-name" {...field} />
                      </FormControl>
                      <Button
                        type="button" variant="outline" size="icon"
                        onClick={() => form.setValue('slug', slugify(form.getValues('name')), {
                          shouldDirty: true, shouldValidate: true,
                        })}
                        aria-label={t('services.regenerateSlug', { defaultValue: 'Regenerate slug from name' })}
                      >
                        <RefreshCw className="h-4 w-4" />
                      </Button>
                    </div>
                    <FormMessage />
                    {slugChanged && (
                      <Alert variant="destructive" className="mt-2">
                        <AlertTriangle className="h-4 w-4" />
                        <AlertTitle>
                          {t('services.slugChangeWarningTitle', {
                            defaultValue: 'Changing the slug will change the public URL',
                          })}
                        </AlertTitle>
                        <AlertDescription>
                          {t('services.slugChangeWarningDescription', {
                            old: translation.slug,
                            new: watchedSlug,
                            defaultValue:
                              'The URL will change from /{{old}} to /{{new}}. Any shared link, bookmark, or integration using the old URL will stop working.',
                          })}
                        </AlertDescription>
                      </Alert>
                    )}
                  </FormItem>
                )}
              />
              <FormField
                control={form.control} name="subtitle"
                render={({ field }) => (
                  <FormItem className="space-y-1.5">
                    <FormLabel>{t('services.fields.subtitle', { defaultValue: 'Subtitle' })}</FormLabel>
                    <FormControl><Input {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control} name="short_description"
                render={({ field }) => (
                  <FormItem className="space-y-1.5">
                    <FormLabel>{t('services.fields.shortDescription', { defaultValue: 'Short description' })}</FormLabel>
                    <FormControl><Textarea rows={2} {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control} name="description"
                render={({ field }) => (
                  <FormItem className="space-y-1.5">
                    <FormLabel>{t('services.fields.description', { defaultValue: 'Description' })}</FormLabel>
                    <FormControl><Textarea rows={5} {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            <DialogFooter className="!mx-0 !mb-0 shrink-0 border-t">
              <Button type="button" variant="outline" onClick={() => handleDialogOpenChange(false)}>
                {t('common.cancel', { defaultValue: 'Cancel' })}
              </Button>
              <Button type="submit" disabled={!form.formState.isDirty || form.formState.isSubmitting}>
                {form.formState.isSubmitting
                  ? t('common.saving', { defaultValue: 'Saving…' })
                  : t('common.save', { defaultValue: 'Save' })}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>

      <Dialog open={pendingValues !== null} onOpenChange={(o) => !o && setPendingValues(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('services.slugChangeConfirmTitle', { defaultValue: 'Confirm URL change' })}</DialogTitle>
            <DialogDescription>
              {t('services.slugChangeConfirmDescription', {
                defaultValue:
                  'The public URL of this service will change. Shared links, bookmarks, or integrations using the old URL will stop working.',
              })}
            </DialogDescription>
          </DialogHeader>
          <p className="font-mono text-xs">
            <span className="text-muted-foreground">/{translation.slug}</span>
            {' → '}
            <span className="text-foreground">/{pendingValues?.slug ?? ''}</span>
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPendingValues(null)}>
              {t('common.cancel', { defaultValue: 'Cancel' })}
            </Button>
            <Button
              variant="destructive"
              onClick={async () => {
                const v = pendingValues
                setPendingValues(null)
                if (v) await persist(v)
              }}
            >
              {t('services.slugChangeConfirmAction', { defaultValue: 'Change URL and save' })}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={discardOpen} onOpenChange={setDiscardOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('services.discardChangesTitle', { defaultValue: 'Discard unsaved changes?' })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('services.discardChangesDescription', {
                defaultValue: 'You have unsaved changes. If you close now, they will be lost.',
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('services.discardChangesKeep', { defaultValue: 'Keep editing' })}</AlertDialogCancel>
            <AlertDialogAction onClick={() => { setDiscardOpen(false); onClose() }}>
              {t('services.discardChangesLeave', { defaultValue: 'Discard' })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  )
}

interface AddServiceTranslationDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  availableLocales: string[]
  initialLocale?: string | null
  sourceLocale: string
  onCreated: (tr: ServiceTranslation) => void
  onTranslated: () => Promise<void> | void
  serviceId: string
}

function AddServiceTranslationDialog({ open, onOpenChange, ...rest }: AddServiceTranslationDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="cmp-add-service-translation-dialog">
        {open && <AddServiceTranslationDialogBody onClose={() => onOpenChange(false)} {...rest} />}
      </DialogContent>
    </Dialog>
  )
}

function AddServiceTranslationDialogBody({
  onClose, availableLocales, initialLocale, sourceLocale, onCreated, onTranslated, serviceId,
}: Omit<AddServiceTranslationDialogProps, 'open' | 'onOpenChange'> & { onClose: () => void }) {
  const { t } = useTranslation()
  const locale = initialLocale ?? availableLocales[0] ?? ''
  const [name, setName] = useState('')
  const [autoTranslate, setAutoTranslate] = useState(true)
  const [submitting, setSubmitting] = useState(false)

  const submit = async () => {
    if (!locale) return
    if (!autoTranslate && !name.trim()) return
    setSubmitting(true)
    try {
      if (autoTranslate) {
        await translateService(serviceId, locale, false)
        await onTranslated()
        toast.success(t('services.translated', { defaultValue: 'Translation created' }))
      } else {
        const tr = await createServiceTranslation(serviceId, { locale, name: name.trim() })
        onCreated(tr)
        toast.success(t('services.translationCreated', { defaultValue: 'Translation added' }))
      }
      onClose()
    } catch (err: unknown) {
      const apiErr = err as { error?: string }
      if (autoTranslate) {
        toast.error(
          apiErr.error === 'translation_failed'
            ? t('services.translateFailed', { defaultValue: 'Translation provider failed' })
            : t('services.translateError', { defaultValue: 'Could not translate' }),
        )
      } else {
        toast.error(t('services.translationCreateError', { defaultValue: 'Could not add translation' }))
      }
    } finally {
      setSubmitting(false)
    }
  }

  const canSubmit = locale && (autoTranslate || name.trim())
  const submitLabel = submitting
    ? (autoTranslate
        ? t('services.translating', { defaultValue: 'Translating…' })
        : t('common.saving', { defaultValue: 'Saving…' }))
    : (autoTranslate
        ? t('services.translateAction', { defaultValue: 'Translate' })
        : t('common.add', { defaultValue: 'Add' }))

  return (
    <>
      <DialogHeader className="cmp-add-service-translation-dialog-body">
        <DialogTitle>
          {t('services.addLanguageWithLocale', {
            locale: locale.toUpperCase(),
            defaultValue: 'Add {{locale}} translation',
          })}
        </DialogTitle>
      </DialogHeader>
      <div className="space-y-4">
        <div className="flex items-center justify-between rounded-md border border-border p-3">
          <div className="pr-3">
            <Label className="cursor-pointer" htmlFor="auto-translate-service-switch">
              {t('services.autoTranslateLabel', { defaultValue: 'Auto-translate with AI' })}
            </Label>
            <p className="mt-1 text-xs text-muted-foreground">
              {t('services.autoTranslateHint', {
                source: sourceLocale.toUpperCase(),
                defaultValue:
                  'Uses DeepL to translate from {{source}} automatically. You can review and edit afterwards.',
              })}
            </p>
          </div>
          <Switch
            id="auto-translate-service-switch"
            checked={autoTranslate}
            onCheckedChange={setAutoTranslate}
          />
        </div>

        {!autoTranslate && (
          <div className="space-y-1.5">
            <Label>{t('services.fields.name', { defaultValue: 'Name' })}</Label>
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
