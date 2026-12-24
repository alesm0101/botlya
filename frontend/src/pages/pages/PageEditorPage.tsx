import { useEffect, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import * as z from 'zod'
import { useTranslation } from 'react-i18next'
import { useParams } from 'react-router'
import { toast } from 'sonner'
import { Activity, AlertTriangle, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Form, FormControl, FormField, FormItem, FormLabel, FormMessage,
} from '@/components/ui/form'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import {
  getPage, createPageTranslation, updatePageTranslation, translatePage,
  deletePageTranslation, listPageTranslationsTrash, restorePageTranslation,
  type Page, type PageTranslation,
} from '@/lib/pages'
import { canDelete, canEdit } from '@/lib/permissions'
import { TranslationTrashSection } from '@/components/translations/TranslationTrashSection'
import { cn, slugify } from '@/lib/utils'
import { useUrlFlag } from '@/hooks/useUrlFlag'
import { useUrlModal } from '@/hooks/useUrlModal'
import { useAuthStore } from '@/stores/auth'
import { usePagesContext } from './pages-context'
import { BlocksSection } from './components/BlocksSection'
import { PageDialog } from './components/PageDialog'
import { AuditLogSheet } from '@/components/AuditLogSheet'

function formatRelative(iso: string, t: (key: string, opts?: Record<string, unknown>) => string): string {
  const ms = Date.now() - new Date(iso).getTime()
  const min = Math.floor(ms / 60000)
  if (min < 1) return t('audit.justNow', { defaultValue: 'just now' })
  if (min < 60) return t('audit.minutesAgo', { count: min, defaultValue: '{{count}}m ago' })
  const hours = Math.floor(min / 60)
  if (hours < 24) return t('audit.hoursAgo', { count: hours, defaultValue: '{{count}}h ago' })
  const days = Math.floor(hours / 24)
  return t('audit.daysAgo', { count: days, defaultValue: '{{count}}d ago' })
}

const translationSchema = z.object({
  title: z.string().min(1).max(255),
  slug: z.string().regex(/^[a-z0-9-]*$/, 'Only lowercase letters, numbers and hyphens').max(255),
  subtitle: z.string().max(255).optional().or(z.literal('')),
  description: z.string().optional().or(z.literal('')),
  short_description: z.string().max(300).optional().or(z.literal('')),
  meta_title: z.string().max(255).optional().or(z.literal('')),
  meta_description: z.string().optional().or(z.literal('')),
})
type TranslationValues = z.infer<typeof translationSchema>

export function PageEditorPage() {
  const { t } = useTranslation()
  const { id } = useParams<{ id: string }>()
  const user = useAuthStore((s) => s.user)
  const editAllowed = canEdit(user)
  const deleteAllowed = canDelete(user)
  const { pages, defaultLocale, supportedLocales, upsertPage } = usePagesContext()
  const [page, setPage] = useState<Page | null>(null)
  const [loading, setLoading] = useState(true)
  const [activeLocale, setActiveLocale] = useState<string>(defaultLocale)
  const [addLocaleOpen, setAddLocaleOpen] = useState(false)
  const [addLocalePreset, setAddLocalePreset] = useState<string | null>(null)
  const [trashRefreshKey, setTrashRefreshKey] = useState(0)

  const editTranslationModal = useUrlModal('edit-page-translation')
  const editPageModal = useUrlFlag('edit')
  const activityModal = useUrlModal('activity')

  useEffect(() => {
    if (!id) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data-fetch loading state
    setLoading(true)
    getPage(id)
      .then((p) => {
        setPage(p)
        const hasDefault = p.translations.some((tr) => tr.locale === defaultLocale)
        setActiveLocale(
          hasDefault ? defaultLocale : (p.translations[0]?.locale ?? defaultLocale),
        )
      })
      .catch(() => setPage(null))
      .finally(() => setLoading(false))
  }, [id, defaultLocale])

  // Sync local state with context updates so edits done in the sidebar
  // (toggle active, move up/down, rename, etc.) reflect immediately here.
  useEffect(() => {
    const fresh = pages.find((p) => p.id === id)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sync local state with context
    if (fresh) setPage(fresh)
  }, [pages, id])

  if (loading || !page) {
    return (
      <div className="cmp-page-editor-page space-y-3 p-6">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-80 w-full" />
      </div>
    )
  }

  const translatedLocales = page.translations.map((tr) => tr.locale).toSorted((a, b) => {
    if (a === defaultLocale) return -1
    if (b === defaultLocale) return 1
    return a.localeCompare(b)
  })
  const availableToAdd = supportedLocales.filter((l) => !translatedLocales.includes(l))
  const currentTr = page.translations.find((tr) => tr.locale === activeLocale)
  const defaultTr = page.translations.find((tr) => tr.locale === defaultLocale) ?? null

  return (
    <div className="cmp-page-editor-page space-y-6 p-4 lg:p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-foreground">
            {currentTr?.title || t('pages.editorTitle', { defaultValue: 'Edit page' })}
          </h1>
          <p className="text-sm text-muted-foreground">
            /{currentTr?.slug ?? '—'}
          </p>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span>
              {t('audit.updatedAt', {
                when: formatRelative(page.updated_at, t),
                defaultValue: 'Updated {{when}}',
              })}
            </span>
            <span aria-hidden>·</span>
            <button
              type="button"
              onClick={() => activityModal.openModal({ modalId: page.id })}
              className="inline-flex items-center gap-1 text-indigo-500 hover:text-indigo-600 hover:underline"
            >
              <Activity className="h-3.5 w-3.5" />
              {t('audit.viewActivity', { defaultValue: 'View activity' })}
            </button>
          </p>
        </div>
        {editAllowed && (
          <Button onClick={() => editPageModal.openFlag()}>
            <Pencil className="mr-1 h-4 w-4" />
            {t('pages.editPage', { defaultValue: 'Edit page' })}
          </Button>
        )}
      </div>

      <Tabs value={activeLocale} onValueChange={setActiveLocale}>
        <div className="flex flex-wrap items-center gap-2">
          <TabsList>
            {translatedLocales.map((loc) => {
              const trStatus = page.translations.find((tr) => tr.locale === loc)?.translation_status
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
                  title={t('pages.addLanguageLocale', {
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
              await deletePageTranslation(page.id, currentTr.locale)
              // Derive from the render snapshot (updaters must stay pure —
              // reading captured vars out of them relies on eager evaluation,
              // not a React contract); the setter itself stays functional so
              // concurrent block changes aren't clobbered.
              const remaining = page.translations.filter((tr) => tr.id !== currentTr.id)
              setPage((prev) => prev && {
                ...prev,
                translations: prev.translations.filter((tr) => tr.id !== currentTr.id),
              })
              upsertPage({ ...page, translations: remaining })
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
              const updated = await updatePageTranslation(page.id, currentTr.locale, {
                translation_status: next,
              })
              const nextPage = {
                ...page,
                translations: page.translations.map((tr) => (tr.id === updated.id ? updated : tr)),
              }
              setPage(nextPage)
              upsertPage(nextPage)
              toast.success(
                next === 'published'
                  ? t('pages.published', { defaultValue: 'Translation published' })
                  : t('pages.unpublished', { defaultValue: 'Translation unpublished' }),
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
          const trashed = await listPageTranslationsTrash(page.id)
          return trashed.map((tr) => ({ id: tr.id, locale: tr.locale, title: tr.title }))
        }}
        restore={async (locale, override) => {
          await restorePageTranslation(page.id, locale, override)
        }}
        onRestored={async (locale) => {
          const fresh = await getPage(page.id)
          setPage(fresh)
          upsertPage(fresh)
          setActiveLocale(locale)
        }}
      />

      <BlocksSection
        pageId={page.id}
        locale={activeLocale}
        blocks={page.blocks}
        canEdit={editAllowed}
        canRestore={deleteAllowed}
        onBlocksChange={(nextBlocks) => {
          const updated = { ...page, blocks: nextBlocks }
          setPage(updated)
          upsertPage(updated)
        }}
      />

      {editAllowed && editTranslationModal.open && currentTr && editTranslationModal.modalId === currentTr.locale && (
        <EditTranslationDialog
          onClose={editTranslationModal.closeModal}
          page={page}
          translation={currentTr}
          onSaved={async (next) => {
            const optimistic = {
              ...page,
              translations: page.translations.map((t2) => (t2.id === next.id ? next : t2)),
            }
            setPage(optimistic)
            upsertPage(optimistic)
            // Editing the source locale may have flipped published siblings to
            // stale via backend signal — refetch so the UI reflects it.
            if (next.locale === defaultLocale) {
              const fresh = await getPage(page.id)
              setPage(fresh)
              upsertPage(fresh)
            }
          }}
        />
      )}

      {editAllowed && editPageModal.open && defaultTr && (
        <PageDialog
          open
          onClose={() => editPageModal.closeFlag()}
          mode={{ kind: 'edit', page, defaultTranslation: defaultTr }}
        />
      )}

      <AddTranslationDialog
        open={editAllowed && addLocaleOpen}
        onOpenChange={(open) => {
          setAddLocaleOpen(open)
          if (!open) setAddLocalePreset(null)
        }}
        availableLocales={availableToAdd}
        initialLocale={addLocalePreset}
        sourceLocale={defaultLocale}
        pageId={page.id}
        onCreated={(newTr) => {
          const updated = { ...page, translations: [...page.translations, newTr] }
          setPage(updated)
          upsertPage(updated)
          setActiveLocale(newTr.locale)
        }}
        onTranslated={async () => {
          const fresh = await getPage(page.id)
          setPage(fresh)
          upsertPage(fresh)
          const last = fresh.translations[fresh.translations.length - 1]
          if (last) setActiveLocale(last.locale)
        }}
      />

      <AuditLogSheet
        open={activityModal.open}
        onOpenChange={(o) => !o && activityModal.closeModal()}
        modelName="Page"
        objectId={activityModal.modalId}
        title={currentTr?.title || page.id}
        createdAt={page.created_at}
        updatedAt={page.updated_at}
      />

    </div>
  )
}

function TranslationPreview({
  translation, canEdit, canDelete, onEdit, onDelete, onToggleStatus,
}: {
  translation: PageTranslation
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
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      {value ? (
        <p
          className={
            opts?.multiline
              ? 'whitespace-pre-wrap text-sm text-foreground'
              : 'text-sm text-foreground'
          }
        >
          {value}
        </p>
      ) : (
        <p className="text-sm italic text-muted-foreground/70">{emptyLabel}</p>
      )}
    </div>
  )

  return (
    <div className="cmp-translation-preview rounded-lg border border-border bg-card p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {translation.locale.toUpperCase()}
          </p>
          <Badge variant={isPublished ? 'default' : 'secondary'} className="capitalize">
            {t(`pages.translationStatus.${translation.translation_status}`, {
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
                ? t('pages.unpublishTranslation', { defaultValue: 'Unpublish' })
                : t('pages.publishTranslation', { defaultValue: 'Publish' })}
            </Button>
            <Button size="sm" onClick={onEdit}>
              <Pencil className="mr-1 h-4 w-4" />
              {t('pages.editor.editTranslation', { defaultValue: 'Edit translation' })}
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
          <AlertTitle>{t('pages.staleBannerTitle', { defaultValue: 'Out of date' })}</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3 text-amber-700/90 dark:text-amber-300/90">
            <span>
              {t('pages.staleBannerDescription', {
                defaultValue:
                  'The source translation has changed since this one was published. Review the content and mark it as up to date.',
              })}
            </span>
            {canEdit && (
              <Button size="sm" variant="outline" onClick={() => void onToggleStatus('published')}>
                {t('pages.markUpToDate', { defaultValue: 'Mark as up to date' })}
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}
      <div className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2">
        {row(t('pages.fields.title', { defaultValue: 'Title' }), translation.title)}
        {row(t('pages.fields.subtitle', { defaultValue: 'Subtitle' }), translation.subtitle)}
        {row(
          t('pages.fields.shortDescription', { defaultValue: 'Short description' }),
          translation.short_description,
          { colSpan: 2 },
        )}
        {row(
          t('pages.fields.description', { defaultValue: 'Description' }),
          translation.description,
          { multiline: true, colSpan: 2 },
        )}
      </div>
      <div className="border-t border-border pt-4 space-y-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {t('pages.editor.seo', { defaultValue: 'SEO' })}
        </p>
        <div className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2">
          {row(t('pages.fields.metaTitle', { defaultValue: 'Meta title' }), translation.meta_title)}
          {row(
            t('pages.fields.metaDescription', { defaultValue: 'Meta description' }),
            translation.meta_description,
          )}
        </div>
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
              {t('pages.unpublishTranslationTitle', {
                locale: translation.locale.toUpperCase(),
                defaultValue: 'Unpublish {{locale}} translation?',
              })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('pages.unpublishTranslationDescription', {
                defaultValue:
                  'This translation will be hidden from the public site. The page stays active in other published languages.',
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
              {t('pages.unpublishTranslation', { defaultValue: 'Unpublish' })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function EditTranslationDialog({
  onClose, page, translation, onSaved,
}: {
  onClose: () => void
  page: Page
  translation: PageTranslation
  onSaved: (tr: PageTranslation) => void
}) {
  const { t } = useTranslation()
  const [pendingValues, setPendingValues] = useState<TranslationValues | null>(null)
  const [discardOpen, setDiscardOpen] = useState(false)
  const form = useForm<TranslationValues>({
    resolver: zodResolver(translationSchema),
    defaultValues: {
      title: translation.title,
      slug: translation.slug,
      subtitle: translation.subtitle,
      description: translation.description,
      short_description: translation.short_description,
      meta_title: translation.meta_title,
      meta_description: translation.meta_description,
    },
  })

  const watchedSlug = useWatch({ control: form.control, name: 'slug' })
  const slugChanged = watchedSlug !== translation.slug

  const persist = async (values: TranslationValues) => {
    try {
      const payload = translation.translation_status === 'stale'
        ? { ...values, translation_status: 'published' as const }
        : values
      const next = await updatePageTranslation(page.id, translation.locale, payload)
      onSaved(next)
      toast.success(t('common.saved', { defaultValue: 'Saved' }))
      onClose()
    } catch {
      toast.error(t('common.saveError', { defaultValue: 'Could not save' }))
    }
  }

  const onSubmit = async (values: TranslationValues) => {
    if (values.slug !== translation.slug) {
      setPendingValues(values)
      return
    }
    await persist(values)
  }

  const confirmSlugChange = async () => {
    if (!pendingValues) return
    const values = pendingValues
    setPendingValues(null)
    await persist(values)
  }

  const handleDialogOpenChange = (open: boolean) => {
    if (!open) {
      if (form.formState.isDirty) {
        setDiscardOpen(true)
      } else {
        onClose()
      }
    }
  }

  return (
    <Dialog open onOpenChange={handleDialogOpenChange}>
      <DialogContent className="cmp-edit-translation-dialog sm:max-w-lg flex flex-col max-h-[90vh] gap-0 p-0">
        <DialogHeader className="shrink-0 p-4 pb-3 border-b">
          <DialogTitle>
            {t('pages.editor.editTranslation', { defaultValue: 'Edit translation' })}
            {' — '}{translation.locale.toUpperCase()}
          </DialogTitle>
        </DialogHeader>
        <Form {...form}>
          <form
            onSubmit={form.handleSubmit(onSubmit)}
            className="flex flex-col min-h-0 flex-1"
          >
            <div className="flex-1 min-h-0 overflow-y-auto px-4 pt-5 pb-4 space-y-2.5">
            <FormField
              control={form.control} name="title"
              render={({ field }) => (
                <FormItem className="space-y-1.5">
                  <FormLabel>{t('pages.fields.title', { defaultValue: 'Title' })}</FormLabel>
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
                      <Input className="font-mono text-sm" placeholder="auto-from-title" {...field} />
                    </FormControl>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      onClick={() => {
                        const currentTitle = form.getValues('title')
                        form.setValue('slug', slugify(currentTitle), {
                          shouldDirty: true, shouldValidate: true,
                        })
                      }}
                      aria-label={t('pages.regenerateSlug', { defaultValue: 'Regenerate slug from title' })}
                    >
                      <RefreshCw className="h-4 w-4" />
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {t('pages.slugHint', {
                      defaultValue: 'URL path segment. Click the refresh button to regenerate from the title.',
                    })}
                  </p>
                  <FormMessage />
                  {slugChanged && (
                    <Alert variant="destructive" className="mt-2">
                      <AlertTriangle className="h-4 w-4" />
                      <AlertTitle>
                        {t('pages.slugChangeWarningTitle', {
                          defaultValue: 'Changing the slug will change the public URL',
                        })}
                      </AlertTitle>
                      <AlertDescription>
                        {t('pages.slugChangeWarningDescription', {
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
                  <FormLabel>{t('pages.fields.subtitle', { defaultValue: 'Subtitle' })}</FormLabel>
                  <FormControl><Input {...field} /></FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control} name="short_description"
              render={({ field }) => (
                <FormItem className="space-y-1.5">
                  <FormLabel>
                    {t('pages.fields.shortDescription', { defaultValue: 'Short description' })}
                  </FormLabel>
                  <FormControl><Textarea rows={2} {...field} /></FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control} name="description"
              render={({ field }) => (
                <FormItem className="space-y-1.5">
                  <FormLabel>{t('pages.fields.description', { defaultValue: 'Description' })}</FormLabel>
                  <FormControl><Textarea rows={5} {...field} /></FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control} name="meta_title"
              render={({ field }) => (
                <FormItem className="space-y-1.5">
                  <FormLabel>{t('pages.fields.metaTitle', { defaultValue: 'Meta title' })}</FormLabel>
                  <FormControl><Input {...field} /></FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control} name="meta_description"
              render={({ field }) => (
                <FormItem className="space-y-1.5">
                  <FormLabel>
                    {t('pages.fields.metaDescription', { defaultValue: 'Meta description' })}
                  </FormLabel>
                  <FormControl><Textarea rows={2} {...field} /></FormControl>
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
            <DialogTitle>
              {t('pages.slugChangeConfirmTitle', { defaultValue: 'Confirm URL change' })}
            </DialogTitle>
            <DialogDescription>
              {t('pages.slugChangeConfirmDescription', {
                defaultValue:
                  'The public URL of this page will change. Any shared link, bookmark, or integration using the old URL will stop working.',
              })}
            </DialogDescription>
            <p className="font-mono text-xs">
              <span className="text-muted-foreground">/{translation.slug}</span>
              {' → '}
              <span className="text-foreground">/{pendingValues?.slug ?? ''}</span>
            </p>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPendingValues(null)}>
              {t('common.cancel', { defaultValue: 'Cancel' })}
            </Button>
            <Button variant="destructive" onClick={confirmSlugChange}>
              {t('pages.slugChangeConfirmAction', { defaultValue: 'Change URL and save' })}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={discardOpen} onOpenChange={setDiscardOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('pages.discardChangesTitle', { defaultValue: 'Discard unsaved changes?' })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('pages.discardChangesDescription', {
                defaultValue: 'You have unsaved changes. If you close now, they will be lost.',
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('pages.discardChangesKeep', { defaultValue: 'Keep editing' })}</AlertDialogCancel>
            <AlertDialogAction onClick={() => { setDiscardOpen(false); onClose() }}>
              {t('pages.discardChangesLeave', { defaultValue: 'Discard' })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  )
}

interface AddTranslationDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  availableLocales: string[]
  initialLocale?: string | null
  sourceLocale: string
  onCreated: (tr: PageTranslation) => void
  onTranslated: () => Promise<void> | void
  pageId: string
}

function AddTranslationDialog({ open, onOpenChange, ...rest }: AddTranslationDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="cmp-add-translation-dialog">
        {open && <AddTranslationDialogBody onClose={() => onOpenChange(false)} {...rest} />}
      </DialogContent>
    </Dialog>
  )
}

function AddTranslationDialogBody({
  onClose, availableLocales, initialLocale, sourceLocale, onCreated, onTranslated, pageId,
}: Omit<AddTranslationDialogProps, 'open' | 'onOpenChange'> & { onClose: () => void }) {
  const { t } = useTranslation()
  const locale = initialLocale ?? availableLocales[0] ?? ''
  const [title, setTitle] = useState('')
  const [autoTranslate, setAutoTranslate] = useState(true)
  const [submitting, setSubmitting] = useState(false)

  const submit = async () => {
    if (!locale) return
    if (!autoTranslate && !title.trim()) return
    setSubmitting(true)
    try {
      if (autoTranslate) {
        await translatePage(pageId, locale, false)
        await onTranslated()
        toast.success(t('pages.translated', { defaultValue: 'Translated successfully' }))
      } else {
        const tr = await createPageTranslation(pageId, { locale, title: title.trim() })
        onCreated(tr)
        toast.success(t('pages.translationCreated', { defaultValue: 'Translation added' }))
      }
      onClose()
    } catch (err: unknown) {
      const apiErr = err as { error?: string }
      if (autoTranslate) {
        toast.error(
          apiErr.error === 'translation_failed'
            ? t('pages.translateFailed', { defaultValue: 'Translation provider failed' })
            : t('pages.translateError', { defaultValue: 'Could not translate' }),
        )
      } else {
        toast.error(t('pages.translationCreateError', { defaultValue: 'Could not add translation' }))
      }
    } finally {
      setSubmitting(false)
    }
  }

  const canSubmit = locale && (autoTranslate || title.trim())
  const submitLabel = submitting
    ? (autoTranslate
        ? t('pages.translating', { defaultValue: 'Translating…' })
        : t('common.saving', { defaultValue: 'Saving…' }))
    : (autoTranslate
        ? t('pages.translateAction', { defaultValue: 'Translate' })
        : t('common.add', { defaultValue: 'Add' }))

  return (
    <>
      <DialogHeader className="cmp-add-translation-dialog-body">
        <DialogTitle>
          {t('pages.addLanguageWithLocale', {
            locale: locale.toUpperCase(),
            defaultValue: 'Add {{locale}} translation',
          })}
        </DialogTitle>
      </DialogHeader>
        <div className="space-y-4">
          <div className="flex items-center justify-between rounded-md border border-border p-3">
            <div className="pr-3">
              <Label className="cursor-pointer" htmlFor="auto-translate-switch">
                {t('pages.autoTranslateLabel', {
                  defaultValue: 'Auto-translate with AI',
                })}
              </Label>
              <p className="text-xs text-muted-foreground mt-1">
                {t('pages.autoTranslateHint', {
                  source: sourceLocale.toUpperCase(),
                  defaultValue:
                    'Uses DeepL to translate from {{source}} automatically. You can review and edit afterwards.',
                })}
              </p>
            </div>
            <Switch
              id="auto-translate-switch"
              checked={autoTranslate}
              onCheckedChange={setAutoTranslate}
            />
          </div>

        {!autoTranslate && (
          <div className="space-y-1.5">
            <Label>{t('pages.fields.title', { defaultValue: 'Title' })}</Label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} />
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
