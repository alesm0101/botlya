import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import * as z from 'zod'
import { useTranslation } from 'react-i18next'
import { useParams } from 'react-router'
import { toast } from 'sonner'
import { AlertTriangle, Pencil, Plus, RefreshCw } from 'lucide-react'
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
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import {
  getPage, updatePage, createPageTranslation, updatePageTranslation, translatePage,
  type Page, type PageTranslation,
} from '@/lib/pages'
import { slugify } from '@/lib/utils'
import { useUrlModal } from '@/hooks/useUrlModal'
import { usePagesContext } from './pages-context'
import { BlocksSection } from './components/BlocksSection'
import { displayTitle, getAvailableParents } from '@/lib/page-tree'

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
  const { pages, defaultLocale, supportedLocales, upsertPage, refetch } = usePagesContext()
  const [page, setPage] = useState<Page | null>(null)
  const [loading, setLoading] = useState(true)
  const [activeLocale, setActiveLocale] = useState<string>(defaultLocale)
  const [addLocaleOpen, setAddLocaleOpen] = useState(false)
  const [addLocalePreset, setAddLocalePreset] = useState<string | null>(null)

  const editModal = useUrlModal('edit-page-translation')
  const [pendingStatus, setPendingStatus] = useState<Page['status'] | null>(null)

  useEffect(() => {
    if (!id) return
    setLoading(true)
    getPage(id)
      .then((p) => {
        setPage(p)
        const first = p.translations[0]?.locale ?? defaultLocale
        setActiveLocale(first)
      })
      .finally(() => setLoading(false))
  }, [id, defaultLocale])

  // Sync local state with context updates so edits done in the sidebar
  // (toggle active, move up/down, rename, etc.) reflect immediately here.
  useEffect(() => {
    const fresh = pages.find((p) => p.id === id)
    if (fresh) setPage(fresh)
  }, [pages, id])

  if (loading || !page) {
    return (
      <div className="space-y-3 p-6">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-80 w-full" />
      </div>
    )
  }

  const translatedLocales = [...page.translations.map((tr) => tr.locale)].sort((a, b) => {
    if (a === defaultLocale) return -1
    if (b === defaultLocale) return 1
    return a.localeCompare(b)
  })
  const availableToAdd = supportedLocales.filter((l) => !translatedLocales.includes(l))
  const currentTr = page.translations.find((tr) => tr.locale === activeLocale)

  const onPageUpdate = async (updates: Partial<Page>) => {
    try {
      const updated = await updatePage(page.id, updates)
      setPage(updated)
      upsertPage(updated)
      toast.success(t('common.saved', { defaultValue: 'Saved' }))
      // parent change affects the tree structure — refetch so the sidebar rerenders
      if ('parent' in updates) void refetch()
    } catch {
      toast.error(t('common.saveError', { defaultValue: 'Could not save' }))
    }
  }

  const parentOptions = getAvailableParents(pages, page.id)

  return (
    <div className="space-y-6 p-4 lg:p-6">
      <div>
        <h1 className="text-xl font-bold text-foreground">
          {currentTr?.title || t('pages.editorTitle', { defaultValue: 'Edit page' })}
        </h1>
        <p className="text-sm text-muted-foreground">
          /{currentTr?.slug ?? '—'}
        </p>
      </div>

      <div className="rounded-lg border border-border bg-card p-4 space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-6">
          <div className="flex items-center gap-3 flex-1">
            <Label className="w-20 shrink-0">
              {t('pages.fields.status', { defaultValue: 'Status' })}
            </Label>
            <Select
              value={page.status}
              onValueChange={(v) => {
                if (!v) return
                const next = v as Page['status']
                if (page.status === 'active' && next !== 'active') {
                  setPendingStatus(next)
                  return
                }
                onPageUpdate({ status: next })
              }}
            >
              <SelectTrigger className="flex-1">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="draft">Draft</SelectItem>
                <SelectItem value="active">Active</SelectItem>
                <SelectItem value="archived">Archived</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-center gap-3">
            <Label className="w-20 shrink-0 sm:w-auto">
              {t('pages.fields.order', { defaultValue: 'Order' })}
            </Label>
            {(() => {
              const siblings = pages.filter((p) => p.parent === page.parent && p.id !== page.id)
              const minSiblingOrder = siblings.length === 0 ? 0 : Math.min(...siblings.map((s) => s.order))
              const maxSiblingOrder = siblings.length === 0 ? 0 : Math.max(...siblings.map((s) => s.order))
              const isFirst = siblings.length === 0 || page.order <= minSiblingOrder
              const isLast = siblings.length === 0 || page.order >= maxSiblingOrder
              const value = isFirst && isLast ? 'only' : isFirst ? 'first' : isLast ? 'last' : 'middle'
              return (
                <Select
                  value={value}
                  onValueChange={(v) => {
                    if (v === 'first') onPageUpdate({ order: Math.max(0, minSiblingOrder - 1) })
                    else if (v === 'last') onPageUpdate({ order: maxSiblingOrder + 1 })
                  }}
                >
                  <SelectTrigger className="w-40">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="first">{t('pages.order.first', { defaultValue: 'First' })}</SelectItem>
                    <SelectItem value="last">{t('pages.order.last', { defaultValue: 'Last' })}</SelectItem>
                    {value === 'middle' && (
                      <SelectItem value="middle" disabled>
                        {t('pages.order.middle', { defaultValue: 'Middle ({{n}})', n: page.order })}
                      </SelectItem>
                    )}
                    {value === 'only' && (
                      <SelectItem value="only" disabled>
                        {t('pages.order.only', { defaultValue: 'Only child' })}
                      </SelectItem>
                    )}
                  </SelectContent>
                </Select>
              )
            })()}
          </div>
        </div>
        <div className="flex items-center gap-3">
          <Label className="w-20 shrink-0">
            {t('pages.fields.parent', { defaultValue: 'Parent' })}
          </Label>
          <Select
            value={page.parent ?? '__root__'}
            onValueChange={(v) =>
              onPageUpdate({ parent: v === '__root__' ? null : v })
            }
          >
            <SelectTrigger className="flex-1">
              <SelectValue>
                {page.parent === null
                  ? t('pages.fields.noParent', { defaultValue: '(no parent)' })
                  : displayTitle(
                      pages.find((p) => p.id === page.parent) ?? page,
                      defaultLocale,
                    ) || '(untitled)'}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__root__">
                {t('pages.fields.noParent', { defaultValue: '(no parent)' })}
              </SelectItem>
              {parentOptions.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {displayTitle(p, defaultLocale) || '(untitled)'}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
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
          {availableToAdd.length > 0 && (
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
          onEdit={() => editModal.openModal({ modalId: activeLocale })}
        />
      )}

      <BlocksSection
        pageId={page.id}
        locale={activeLocale}
        blocks={page.blocks}
        onBlocksChange={(nextBlocks) => {
          const updated = { ...page, blocks: nextBlocks }
          setPage(updated)
          upsertPage(updated)
        }}
      />

      {editModal.open && currentTr && editModal.modalId === currentTr.locale && (
        <EditTranslationDialog
          onClose={editModal.closeModal}
          page={page}
          translation={currentTr}
          onSaved={(next) => {
            const updated = {
              ...page,
              translations: page.translations.map((t2) => (t2.id === next.id ? next : t2)),
            }
            setPage(updated)
            upsertPage(updated)
          }}
        />
      )}

      <AddTranslationDialog
        open={addLocaleOpen}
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

      <AlertDialog open={pendingStatus !== null} onOpenChange={(o) => !o && setPendingStatus(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingStatus === 'archived'
                ? t('pages.confirmArchiveTitle', { defaultValue: 'Archive this page?' })
                : t('pages.confirmUnpublishTitle', { defaultValue: 'Unpublish this page?' })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pendingStatus === 'archived'
                ? t('pages.confirmArchiveDescription', {
                    defaultValue: 'The page will be hidden from the public site and moved to archived. You can restore it later.',
                  })
                : t('pages.confirmUnpublishDescription', {
                    defaultValue: 'The page will be hidden from the public site and moved to draft. You can publish it again anytime.',
                  })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel', { defaultValue: 'Cancel' })}</AlertDialogCancel>
            <AlertDialogAction onClick={() => {
              const next = pendingStatus
              setPendingStatus(null)
              if (next) onPageUpdate({ status: next })
            }}>
              {pendingStatus === 'archived'
                ? t('pages.confirmArchiveAction', { defaultValue: 'Archive' })
                : t('pages.confirmUnpublishAction', { defaultValue: 'Unpublish' })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function TranslationPreview({
  translation, onEdit,
}: {
  translation: PageTranslation
  onEdit: () => void
}) {
  const { t } = useTranslation()
  const emptyLabel = t('common.empty', { defaultValue: '(empty)' })
  const row = (label: string, value: string, opts?: { multiline?: boolean }) => (
    <div className="space-y-1">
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
    <div className="rounded-lg border border-border bg-card p-6 space-y-5">
      <div className="flex items-center justify-between gap-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {translation.locale.toUpperCase()}
        </p>
        <Button size="sm" onClick={onEdit}>
          <Pencil className="mr-1 h-4 w-4" />
          {t('pages.editor.editTranslation', { defaultValue: 'Edit translation' })}
        </Button>
      </div>
      {row(t('pages.fields.title', { defaultValue: 'Title' }), translation.title)}
      {row(t('pages.fields.subtitle', { defaultValue: 'Subtitle' }), translation.subtitle)}
      {row(
        t('pages.fields.shortDescription', { defaultValue: 'Short description' }),
        translation.short_description,
      )}
      {row(
        t('pages.fields.description', { defaultValue: 'Description' }),
        translation.description,
        { multiline: true },
      )}
      <div className="border-t border-border pt-4 space-y-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {t('pages.editor.seo', { defaultValue: 'SEO' })}
        </p>
        {row(t('pages.fields.metaTitle', { defaultValue: 'Meta title' }), translation.meta_title)}
        {row(
          t('pages.fields.metaDescription', { defaultValue: 'Meta description' }),
          translation.meta_description,
        )}
      </div>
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

  const watchedSlug = form.watch('slug')
  const slugChanged = watchedSlug !== translation.slug

  const persist = async (values: TranslationValues) => {
    try {
      const next = await updatePageTranslation(page.id, translation.locale, values)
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
      <DialogContent className="sm:max-w-lg flex flex-col max-h-[90vh] gap-0 p-0">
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
            <DialogDescription asChild>
              <div className="space-y-2">
                <p>
                  {t('pages.slugChangeConfirmDescription', {
                    defaultValue:
                      'The public URL of this page will change. Any shared link, bookmark, or integration using the old URL will stop working.',
                  })}
                </p>
                <p className="font-mono text-xs">
                  <span className="text-muted-foreground">/{translation.slug}</span>
                  {' → '}
                  <span className="text-foreground">/{pendingValues?.slug ?? ''}</span>
                </p>
              </div>
            </DialogDescription>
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

function AddTranslationDialog({
  open, onOpenChange, availableLocales, initialLocale, sourceLocale, onCreated, onTranslated, pageId,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  availableLocales: string[]
  initialLocale?: string | null
  sourceLocale: string
  onCreated: (tr: PageTranslation) => void
  onTranslated: () => Promise<void> | void
  pageId: string
}) {
  const { t } = useTranslation()
  const [locale, setLocale] = useState<string>(initialLocale ?? availableLocales[0] ?? '')
  const [title, setTitle] = useState('')
  const [autoTranslate, setAutoTranslate] = useState(true)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    setLocale(initialLocale ?? availableLocales[0] ?? '')
    setTitle('')
    setAutoTranslate(true)
  }, [availableLocales, initialLocale, open])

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
      onOpenChange(false)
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
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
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
              <Input value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t('common.cancel', { defaultValue: 'Cancel' })}
          </Button>
          <Button onClick={submit} disabled={submitting || !canSubmit}>
            {submitLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
