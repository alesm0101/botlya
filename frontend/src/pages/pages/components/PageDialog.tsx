import { useEffect, useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import * as z from 'zod'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { Archive, ArchiveRestore, RefreshCw } from 'lucide-react'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import {
  Form, FormControl, FormField, FormItem, FormLabel, FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import {
  createPage, createPageTranslation, deletePage, updatePage,
  type Page, type PageTranslation, type Status,
} from '@/lib/pages'
import { displayTitle, getAvailableParents } from '@/lib/page-tree'
import { slugify } from '@/lib/utils'
import { usePagesContext } from '../pages-context'

const schema = z.object({
  title: z.string().max(255),
  slug: z.string().regex(/^[a-z0-9-]*$/, 'Only lowercase letters, numbers and hyphens').max(255),
  status: z.enum(['draft', 'active', 'archived']),
  parent: z.string(), // '__root__' or page id
  order: z.enum(['first', 'last', 'keep']),
})
type FormValues = z.infer<typeof schema>

type Mode =
  | { kind: 'create'; parentId: string | null }
  | { kind: 'edit'; page: Page; defaultTranslation: PageTranslation }

interface Props {
  open: boolean
  onClose: () => void
  mode: Mode
}

export function PageDialog({ open, onClose, mode }: Props) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { pages, defaultLocale, refetch, upsertPage } = usePagesContext()
  const isCreate = mode.kind === 'create'

  const initial: FormValues = useMemo(() => {
    if (mode.kind === 'create') {
      return {
        title: '',
        slug: '',
        status: 'draft',
        parent: mode.parentId ?? '__root__',
        order: 'last',
      }
    }
    const { page } = mode
    return {
      title: '',
      slug: '',
      status: page.status,
      parent: page.parent ?? '__root__',
      order: 'keep',
    }
  }, [mode])

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: initial,
  })

  const [discardOpen, setDiscardOpen] = useState(false)
  const [pendingArchive, setPendingArchive] = useState<FormValues | null>(null)

  // Reset form when re-opened or when switching mode/page.
  useEffect(() => {
    if (open) form.reset(initial)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode])

  const watchedStatus = form.watch('status')
  const wasActive = mode.kind === 'edit' && mode.page.status === 'active'
  const willLeaveActive = wasActive && watchedStatus !== 'active'

  // Parent dropdown options. For edit mode, exclude the page itself + its descendants.
  const parentOptions = useMemo(
    () => (mode.kind === 'edit' ? getAvailableParents(pages, mode.page.id) : pages),
    [pages, mode],
  )

  // Sibling order for "first/last" semantics in edit mode.
  const siblingsForOrder = useMemo(() => {
    if (mode.kind !== 'edit') return null
    const parent = mode.page.parent
    return pages.filter((p) => p.parent === parent && p.id !== mode.page.id)
  }, [pages, mode])

  const persist = async (values: FormValues) => {
    const parentId = values.parent === '__root__' ? null : values.parent

    if (mode.kind === 'create') {
      if (!values.title.trim()) {
        form.setError('title', { message: t('pages.fields.titleRequired', { defaultValue: 'Title is required' }) })
        return
      }
      let createdPageId: string | null = null
      try {
        const newPage = await createPage({
          type: 'page',
          status: values.status,
          parent: parentId,
        })
        createdPageId = newPage.id
        await createPageTranslation(newPage.id, {
          locale: defaultLocale,
          title: values.title,
          slug: values.slug || undefined,
        })
        await refetch()
        toast.success(t('pages.created', { defaultValue: 'Page created' }))
        onClose()
        navigate(`/pages/${newPage.id}`)
      } catch (err: unknown) {
        if (createdPageId) {
          try { await deletePage(createdPageId) } catch { /* ignore */ }
        }
        const apiErr = err as { slug?: string[]; detail?: string }
        const slugErr = apiErr.slug?.[0]
        toast.error(slugErr ?? apiErr.detail ?? t('pages.createError', { defaultValue: 'Could not create page' }))
      }
      return
    }

    // edit — canonical only
    const { page } = mode
    try {
      const canonicalUpdates: Partial<{ status: Status; parent: string | null; order: number }> = {}
      if (values.status !== page.status) canonicalUpdates.status = values.status
      if (parentId !== page.parent) canonicalUpdates.parent = parentId
      if (values.order !== 'keep' && siblingsForOrder) {
        const minOrder = siblingsForOrder.length === 0 ? 0 : Math.min(...siblingsForOrder.map((s) => s.order))
        const maxOrder = siblingsForOrder.length === 0 ? 0 : Math.max(...siblingsForOrder.map((s) => s.order))
        canonicalUpdates.order = values.order === 'first' ? Math.max(0, minOrder - 1) : maxOrder + 1
      }
      if (Object.keys(canonicalUpdates).length === 0) {
        onClose()
        return
      }
      const nextPage = await updatePage(page.id, canonicalUpdates)
      upsertPage({ ...nextPage, translations: page.translations, blocks: page.blocks })
      // Parent change affects the tree — refetch so the sidebar rerenders.
      if ('parent' in canonicalUpdates || 'order' in canonicalUpdates) void refetch()
      toast.success(t('common.saved', { defaultValue: 'Saved' }))
      onClose()
    } catch {
      toast.error(t('common.saveError', { defaultValue: 'Could not save' }))
    }
  }

  const onSubmit = async (values: FormValues) => {
    if (willLeaveActive) {
      setPendingArchive(values)
      return
    }
    await persist(values)
  }

  const handleDialogOpenChange = (next: boolean) => {
    if (next) return
    if (form.formState.isDirty) {
      setDiscardOpen(true)
    } else {
      onClose()
    }
  }

  const title = isCreate
    ? t('pages.newPage', { defaultValue: 'New page' })
    : t('pages.editPage', { defaultValue: 'Edit page' })
  const submitLabel = form.formState.isSubmitting
    ? t('common.saving', { defaultValue: 'Saving…' })
    : isCreate
      ? t('common.create', { defaultValue: 'Create' })
      : t('common.save', { defaultValue: 'Save' })

  return (
    <Dialog open={open} onOpenChange={handleDialogOpenChange}>
      <DialogContent className="sm:max-w-2xl flex flex-col max-h-[90vh] gap-0 p-0">
        <DialogHeader className="shrink-0 p-4 pb-3 border-b">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {isCreate
              ? t('pages.dialog.createDescription', {
                  defaultValue: 'Set the basics. You can edit the translation and add blocks afterwards.',
                })
              : t('pages.dialog.editDescription', {
                  defaultValue: 'Edit shared page settings. Use "Edit translation" to change text per language.',
                })}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col min-h-0 flex-1">
            <div className="flex-1 min-h-0 overflow-y-auto px-4 pt-5 pb-4 space-y-3">

              {isCreate && (
                <>
                  <FormField
                    control={form.control} name="title"
                    render={({ field }) => (
                      <FormItem className="space-y-1.5">
                        <FormLabel>{t('pages.fields.title', { defaultValue: 'Title' })}</FormLabel>
                        <FormControl>
                          <Input
                            autoFocus
                            {...field}
                            onChange={(e) => {
                              field.onChange(e)
                              if (!form.getValues('slug')) {
                                form.setValue('slug', slugify(e.target.value), { shouldValidate: true })
                              }
                            }}
                          />
                        </FormControl>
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
                            type="button" variant="outline" size="icon"
                            onClick={() => {
                              form.setValue('slug', slugify(form.getValues('title')), {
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
                      </FormItem>
                    )}
                  />
                </>
              )}

              <FormField
                control={form.control} name="status"
                render={({ field }) => {
                  const isArchived = field.value === 'archived'
                  const isActive = field.value === 'active'
                  const stateLabel = isArchived
                    ? t('pages.status.archived', { defaultValue: 'Archived' })
                    : isActive
                      ? t('pages.status.active', { defaultValue: 'Active' })
                      : t('pages.status.draft', { defaultValue: 'Draft' })
                  return (
                    <FormItem className="flex items-center justify-between gap-3 space-y-0">
                      <FormLabel className="w-24 shrink-0">
                        {t('pages.fields.status', { defaultValue: 'Status' })}
                      </FormLabel>
                      <div className="flex flex-1 items-center justify-between gap-3">
                        <div className="flex items-center gap-2">
                          <Switch
                            checked={isActive}
                            disabled={isArchived}
                            onCheckedChange={(checked) =>
                              field.onChange(checked ? 'active' : 'draft')
                            }
                            aria-label={stateLabel}
                          />
                          <span className="text-sm text-foreground">{stateLabel}</span>
                        </div>
                        {isArchived ? (
                          <Button
                            type="button" variant="outline" size="sm"
                            onClick={() => field.onChange('draft')}
                          >
                            <ArchiveRestore className="mr-1 h-4 w-4" />
                            {t('pages.status.unarchive', { defaultValue: 'Unarchive' })}
                          </Button>
                        ) : (
                          <Button
                            type="button" variant="outline" size="sm"
                            onClick={() => field.onChange('archived')}
                          >
                            <Archive className="mr-1 h-4 w-4" />
                            {t('pages.status.archive', { defaultValue: 'Archive' })}
                          </Button>
                        )}
                      </div>
                    </FormItem>
                  )
                }}
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <FormField
                  control={form.control} name="parent"
                  render={({ field }) => (
                    <FormItem className="flex items-center gap-3 space-y-0">
                      <FormLabel className="w-24 shrink-0">
                        {t('pages.fields.parent', { defaultValue: 'Parent' })}
                      </FormLabel>
                      <Select value={field.value} onValueChange={field.onChange}>
                        <FormControl>
                          <SelectTrigger className="flex-1">
                            <SelectValue>
                              {field.value === '__root__'
                                ? t('pages.fields.noParent', { defaultValue: '(no parent)' })
                                : displayTitle(
                                    pages.find((p) => p.id === field.value) ?? parentOptions[0],
                                    defaultLocale,
                                  ) || '(untitled)'}
                            </SelectValue>
                          </SelectTrigger>
                        </FormControl>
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
                    </FormItem>
                  )}
                />

                {mode.kind === 'edit' && (
                  <FormField
                    control={form.control} name="order"
                    render={({ field }) => {
                      const orderLabels: Record<string, string> = {
                        keep: t('pages.order.keep', { defaultValue: 'Keep current position' }),
                        first: t('pages.order.first', { defaultValue: 'First' }),
                        last: t('pages.order.last', { defaultValue: 'Last' }),
                      }
                      return (
                        <FormItem className="flex items-center gap-3 space-y-0">
                          <FormLabel className="w-24 shrink-0">
                            {t('pages.fields.order', { defaultValue: 'Order' })}
                          </FormLabel>
                          <Select value={field.value} onValueChange={field.onChange}>
                            <FormControl>
                              <SelectTrigger className="flex-1">
                                <SelectValue>{orderLabels[field.value] ?? field.value}</SelectValue>
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              <SelectItem value="keep">{orderLabels.keep}</SelectItem>
                              <SelectItem value="first">{orderLabels.first}</SelectItem>
                              <SelectItem value="last">{orderLabels.last}</SelectItem>
                            </SelectContent>
                          </Select>
                        </FormItem>
                      )
                    }}
                  />
                )}
              </div>

            </div>

            <DialogFooter className="!mx-0 !mb-0 shrink-0 border-t">
              <Button type="button" variant="outline" onClick={() => handleDialogOpenChange(false)}>
                {t('common.cancel', { defaultValue: 'Cancel' })}
              </Button>
              <Button type="submit" disabled={form.formState.isSubmitting || (!isCreate && !form.formState.isDirty)}>
                {submitLabel}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>

      {/* Active→non-active confirmation. */}
      <AlertDialog open={pendingArchive !== null} onOpenChange={(o) => !o && setPendingArchive(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingArchive?.status === 'archived'
                ? t('pages.confirmArchiveTitle', { defaultValue: 'Archive this page?' })
                : t('pages.confirmUnpublishTitle', { defaultValue: 'Unpublish this page?' })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pendingArchive?.status === 'archived'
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
            <AlertDialogAction
              onClick={async () => {
                const v = pendingArchive
                setPendingArchive(null)
                if (v) await persist(v)
              }}
            >
              {pendingArchive?.status === 'archived'
                ? t('pages.confirmArchiveAction', { defaultValue: 'Archive' })
                : t('pages.confirmUnpublishAction', { defaultValue: 'Unpublish' })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Discard-changes confirmation. */}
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
