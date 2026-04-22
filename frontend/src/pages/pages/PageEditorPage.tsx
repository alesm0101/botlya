import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import * as z from 'zod'
import { useTranslation } from 'react-i18next'
import { useParams } from 'react-router'
import { toast } from 'sonner'
import { AlertTriangle, Plus, RefreshCw, Wand2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import {
  Form, FormControl, FormField, FormItem, FormLabel, FormMessage,
} from '@/components/ui/form'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import {
  getPage, updatePage, createPageTranslation, updatePageTranslation, translatePage,
  type Page, type PageTranslation,
} from '@/lib/pages'
import { slugify } from '@/lib/utils'
import { usePagesContext } from './pages-context'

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
  const { defaultLocale, supportedLocales, upsertPage } = usePagesContext()
  const [page, setPage] = useState<Page | null>(null)
  const [loading, setLoading] = useState(true)
  const [activeLocale, setActiveLocale] = useState<string>(defaultLocale)
  const [addLocaleOpen, setAddLocaleOpen] = useState(false)
  const [translateOpen, setTranslateOpen] = useState(false)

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
    } catch {
      toast.error(t('common.saveError', { defaultValue: 'Could not save' }))
    }
  }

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

      <div className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 gap-3">
          <div className="flex flex-col gap-1 flex-1">
            <Label>{t('pages.fields.status', { defaultValue: 'Status' })}</Label>
            <Select value={page.status} onValueChange={(v) => v && onPageUpdate({ status: v as Page['status'] })}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="draft">Draft</SelectItem>
                <SelectItem value="active">Active</SelectItem>
                <SelectItem value="archived">Archived</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1 w-24">
            <Label>{t('pages.fields.order', { defaultValue: 'Order' })}</Label>
            <Input
              type="number"
              defaultValue={page.order}
              onBlur={(e) => {
                const next = Number(e.target.value || 0)
                if (next !== page.order) onPageUpdate({ order: next })
              }}
            />
          </div>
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
              <Button variant="outline" size="sm" onClick={() => setAddLocaleOpen(true)}>
                <Plus className="mr-1 h-4 w-4" />
                {t('pages.addLanguage', { defaultValue: 'Add language' })}
              </Button>
              <Button variant="outline" size="sm" onClick={() => setTranslateOpen(true)}>
                <Wand2 className="mr-1 h-4 w-4" />
                {t('pages.translateWithAi', { defaultValue: 'Translate with AI' })}
              </Button>
            </>
          )}
        </div>
        {page.translations.map((tr) => (
          <TabsContent key={tr.locale} value={tr.locale}>
            <TranslationForm
              page={page}
              translation={tr}
              onSaved={(next) => {
                const updated = {
                  ...page,
                  translations: page.translations.map((t2) =>
                    t2.id === next.id ? next : t2,
                  ),
                }
                setPage(updated)
                upsertPage(updated)
              }}
            />
          </TabsContent>
        ))}
      </Tabs>

      <AddTranslationDialog
        open={addLocaleOpen}
        onOpenChange={setAddLocaleOpen}
        availableLocales={availableToAdd}
        onCreated={(newTr) => {
          const updated = { ...page, translations: [...page.translations, newTr] }
          setPage(updated)
          upsertPage(updated)
          setActiveLocale(newTr.locale)
        }}
        pageId={page.id}
      />

      <TranslateDialog
        open={translateOpen}
        onOpenChange={setTranslateOpen}
        availableLocales={availableToAdd}
        sourceLocale={defaultLocale}
        pageId={page.id}
        onTranslated={async () => {
          const fresh = await getPage(page.id)
          setPage(fresh)
          upsertPage(fresh)
          const last = fresh.translations[fresh.translations.length - 1]
          if (last) setActiveLocale(last.locale)
        }}
      />
    </div>
  )
}

function TranslationForm({
  page, translation, onSaved,
}: {
  page: Page
  translation: PageTranslation
  onSaved: (tr: PageTranslation) => void
}) {
  const { t } = useTranslation()
  const [pendingValues, setPendingValues] = useState<TranslationValues | null>(null)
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

  useEffect(() => {
    form.reset({
      title: translation.title,
      slug: translation.slug,
      subtitle: translation.subtitle,
      description: translation.description,
      short_description: translation.short_description,
      meta_title: translation.meta_title,
      meta_description: translation.meta_description,
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [translation.id])

  const watchedSlug = form.watch('slug')
  const slugChanged = watchedSlug !== translation.slug

  const persist = async (values: TranslationValues) => {
    try {
      const next = await updatePageTranslation(page.id, translation.locale, values)
      onSaved(next)
      toast.success(t('common.saved', { defaultValue: 'Saved' }))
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

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 rounded-lg border border-border bg-card p-4">
        <FormField
          control={form.control} name="title"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('pages.fields.title', { defaultValue: 'Title' })}</FormLabel>
              <FormControl><Input {...field} /></FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control} name="slug"
          render={({ field }) => (
            <FormItem>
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
            <FormItem>
              <FormLabel>{t('pages.fields.subtitle', { defaultValue: 'Subtitle' })}</FormLabel>
              <FormControl><Input {...field} /></FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control} name="short_description"
          render={({ field }) => (
            <FormItem>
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
            <FormItem>
              <FormLabel>{t('pages.fields.description', { defaultValue: 'Description' })}</FormLabel>
              <FormControl><Textarea rows={5} {...field} /></FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control} name="meta_title"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('pages.fields.metaTitle', { defaultValue: 'Meta title' })}</FormLabel>
              <FormControl><Input {...field} /></FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control} name="meta_description"
          render={({ field }) => (
            <FormItem>
              <FormLabel>
                {t('pages.fields.metaDescription', { defaultValue: 'Meta description' })}
              </FormLabel>
              <FormControl><Textarea rows={2} {...field} /></FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <div className="flex justify-end">
          <Button type="submit" disabled={!form.formState.isDirty || form.formState.isSubmitting}>
            {form.formState.isSubmitting
              ? t('common.saving', { defaultValue: 'Saving…' })
              : t('common.save', { defaultValue: 'Save' })}
          </Button>
        </div>
      </form>

      <Dialog open={pendingValues !== null} onOpenChange={(o) => !o && setPendingValues(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {t('pages.slugChangeConfirmTitle', {
                defaultValue: 'Confirm URL change',
              })}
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
              {t('pages.slugChangeConfirmAction', {
                defaultValue: 'Change URL and save',
              })}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Form>
  )
}

function AddTranslationDialog({
  open, onOpenChange, availableLocales, onCreated, pageId,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  availableLocales: string[]
  onCreated: (tr: PageTranslation) => void
  pageId: string
}) {
  const { t } = useTranslation()
  const [locale, setLocale] = useState<string>(availableLocales[0] ?? '')
  const [title, setTitle] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    setLocale(availableLocales[0] ?? '')
  }, [availableLocales, open])

  const submit = async () => {
    if (!locale || !title.trim()) return
    setSubmitting(true)
    try {
      const tr = await createPageTranslation(pageId, { locale, title: title.trim() })
      onCreated(tr)
      toast.success(t('pages.translationCreated', { defaultValue: 'Translation added' }))
      setTitle('')
      onOpenChange(false)
    } catch {
      toast.error(t('pages.translationCreateError', { defaultValue: 'Could not add translation' }))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('pages.addLanguage', { defaultValue: 'Add language' })}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label>Locale</Label>
            <Select value={locale} onValueChange={(v) => v && setLocale(v)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {availableLocales.map((l) => (
                  <SelectItem key={l} value={l}>{l.toUpperCase()}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>{t('pages.fields.title', { defaultValue: 'Title' })}</Label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t('common.cancel', { defaultValue: 'Cancel' })}
          </Button>
          <Button onClick={submit} disabled={submitting || !locale || !title.trim()}>
            {submitting
              ? t('common.saving', { defaultValue: 'Saving…' })
              : t('common.add', { defaultValue: 'Add' })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function TranslateDialog({
  open, onOpenChange, availableLocales, sourceLocale, pageId, onTranslated,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  availableLocales: string[]
  sourceLocale: string
  pageId: string
  onTranslated: () => Promise<void> | void
}) {
  const { t } = useTranslation()
  const [targetLocale, setTargetLocale] = useState<string>(availableLocales[0] ?? '')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    setTargetLocale(availableLocales[0] ?? '')
  }, [availableLocales, open])

  const submit = async () => {
    if (!targetLocale) return
    setSubmitting(true)
    try {
      await translatePage(pageId, targetLocale, false)
      await onTranslated()
      toast.success(t('pages.translated', { defaultValue: 'Translated successfully' }))
      onOpenChange(false)
    } catch (err: unknown) {
      const apiErr = err as { error?: string; message?: string }
      toast.error(
        apiErr.error === 'translation_failed'
          ? t('pages.translateFailed', { defaultValue: 'Translation provider failed' })
          : t('pages.translateError', { defaultValue: 'Could not translate' }),
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {t('pages.translateWithAi', { defaultValue: 'Translate with AI' })}
          </DialogTitle>
          <DialogDescription>
            {t('pages.translateFromDescription', {
              source: sourceLocale.toUpperCase(),
              defaultValue:
                'Creates a new translation from the {{source}} version, auto-translating title, subtitle, descriptions and block content via DeepL.',
            })}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label>{t('pages.translateTargetLabel', { defaultValue: 'Translate to' })}</Label>
            <Select value={targetLocale} onValueChange={(v) => v && setTargetLocale(v)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {availableLocales.map((l) => (
                  <SelectItem key={l} value={l}>{l.toUpperCase()}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t('common.cancel', { defaultValue: 'Cancel' })}
          </Button>
          <Button onClick={submit} disabled={submitting || !targetLocale}>
            {submitting
              ? t('pages.translating', { defaultValue: 'Translating…' })
              : t('pages.translateAction', { defaultValue: 'Translate' })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
