import { useEffect, useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import * as z from 'zod'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { Archive, ArchiveRestore, RefreshCw, Star } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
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
  createService, createServiceTranslation, deleteService, updateService,
  type Service, type ServiceCategory, type ServiceTranslation,
} from '@/lib/services'
import { slugify } from '@/lib/utils'

const NO_CATEGORY = '__none__'

const schema = z.object({
  name: z.string().max(255),
  slug: z.string().regex(/^[a-z0-9-]*$/, 'Only lowercase letters, numbers and hyphens').max(255),
  status: z.enum(['draft', 'active', 'archived']),
  is_featured: z.boolean(),
  category: z.string(),
  price_type: z.enum(['', 'fixed', 'from', 'free', 'range']),
  price: z.string().optional().or(z.literal('')),
  price_max: z.string().optional().or(z.literal('')),
  duration_minutes: z.string().optional().or(z.literal('')),
  capacity: z.string().optional().or(z.literal('')),
})
type FormValues = z.infer<typeof schema>

type Mode =
  | { kind: 'create' }
  | { kind: 'edit'; service: Service; defaultTranslation: ServiceTranslation }

interface Props {
  open: boolean
  onClose: () => void
  mode: Mode
  defaultLocale: string
  categories: ServiceCategory[]
  onSaved: () => void
}

function categoryName(c: ServiceCategory, defaultLocale: string): string {
  const preferred = c.translations.find((t) => t.locale === defaultLocale)
  return preferred?.name ?? c.translations[0]?.name ?? '(untitled)'
}

export function ServiceDialog({
  open, onClose, mode, defaultLocale, categories, onSaved,
}: Props) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const isCreate = mode.kind === 'create'

  const initial: FormValues = useMemo(() => {
    if (mode.kind === 'create') {
      return {
        name: '', slug: '',
        status: 'draft',
        is_featured: false,
        category: NO_CATEGORY,
        price_type: '',
        price: '', price_max: '',
        duration_minutes: '', capacity: '',
      }
    }
    const { service: s } = mode
    return {
      name: '',
      slug: '',
      status: s.status,
      is_featured: s.is_featured,
      category: s.category ?? NO_CATEGORY,
      price_type: s.price_type ?? '',
      price: s.price ?? '',
      price_max: s.price_max ?? '',
      duration_minutes: s.duration_minutes != null ? String(s.duration_minutes) : '',
      capacity: s.capacity != null ? String(s.capacity) : '',
    }
  }, [mode])

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: initial,
  })

  const [pendingArchive, setPendingArchive] = useState<FormValues | null>(null)
  const [discardOpen, setDiscardOpen] = useState(false)

  useEffect(() => {
    if (open) form.reset(initial)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode])

  const watchedStatus = form.watch('status')
  const watchedPriceType = form.watch('price_type')
  const wasActive = mode.kind === 'edit' && mode.service.status === 'active'
  const willLeaveActive = wasActive && watchedStatus !== 'active'

  const persist = async (values: FormValues) => {
    const numericOrNull = (v: string) => (v === '' ? null : Number(v))
    const stringOrNull = (v: string | undefined) => (v === '' || v == null ? null : v)

    const canonical = {
      status: values.status,
      is_featured: values.is_featured,
      category: values.category === NO_CATEGORY ? null : values.category,
      price_type: values.price_type,
      price: stringOrNull(values.price),
      price_max: stringOrNull(values.price_max),
      duration_minutes: numericOrNull(values.duration_minutes ?? ''),
      capacity: numericOrNull(values.capacity ?? ''),
    }

    if (isCreate) {
      if (!values.name.trim()) {
        form.setError('name', { message: t('services.fields.nameRequired', { defaultValue: 'Name is required' }) })
        return
      }
      let createdId: string | null = null
      try {
        const created = await createService(canonical)
        createdId = created.id
        await createServiceTranslation(created.id, {
          locale: defaultLocale,
          name: values.name,
          slug: values.slug || undefined,
        })
        onSaved()
        toast.success(t('services.created', { defaultValue: 'Service created' }))
        onClose()
        navigate(`/services/${created.id}`)
      } catch (err: unknown) {
        if (createdId) { try { await deleteService(createdId) } catch { /* ignore */ } }
        const apiErr = err as { slug?: string[]; detail?: string }
        toast.error(apiErr.slug?.[0] ?? apiErr.detail ?? t('common.saveError', { defaultValue: 'Could not save' }))
      }
      return
    }

    // edit — canonical only
    const { service: s } = mode
    try {
      const diff: Record<string, unknown> = {}
      if (canonical.status !== s.status) diff.status = canonical.status
      if (canonical.is_featured !== s.is_featured) diff.is_featured = canonical.is_featured
      if (canonical.category !== s.category) diff.category = canonical.category
      if (canonical.price_type !== s.price_type) diff.price_type = canonical.price_type
      if (canonical.price !== s.price) diff.price = canonical.price
      if (canonical.price_max !== s.price_max) diff.price_max = canonical.price_max
      if (canonical.duration_minutes !== s.duration_minutes) diff.duration_minutes = canonical.duration_minutes
      if (canonical.capacity !== s.capacity) diff.capacity = canonical.capacity
      if (Object.keys(diff).length === 0) {
        onClose()
        return
      }
      await updateService(s.id, diff)
      onSaved()
      toast.success(t('common.saved', { defaultValue: 'Saved' }))
      onClose()
    } catch (err: unknown) {
      const apiErr = err as { detail?: string }
      toast.error(apiErr.detail ?? t('common.saveError', { defaultValue: 'Could not save' }))
    }
  }

  const onSubmit = async (values: FormValues) => {
    if (willLeaveActive) { setPendingArchive(values); return }
    await persist(values)
  }

  const handleDialogOpenChange = (next: boolean) => {
    if (next) return
    if (form.formState.isDirty) setDiscardOpen(true)
    else onClose()
  }

  const statusLabels: Record<string, string> = {
    draft: t('services.status.draft', { defaultValue: 'Draft' }),
    active: t('services.status.active', { defaultValue: 'Active' }),
    archived: t('services.status.archived', { defaultValue: 'Archived' }),
  }
  const priceTypeLabels: Record<string, string> = {
    '': t('services.priceTypes.none', { defaultValue: 'Not specified' }),
    fixed: t('services.priceTypes.fixed', { defaultValue: 'Fixed' }),
    from: t('services.priceTypes.from', { defaultValue: 'From' }),
    free: t('services.priceTypes.free', { defaultValue: 'Free' }),
    range: t('services.priceTypes.range', { defaultValue: 'Range' }),
  }

  return (
    <Dialog open={open} onOpenChange={handleDialogOpenChange}>
      <DialogContent className="sm:max-w-2xl flex flex-col max-h-[90vh] gap-0 p-0">
        <DialogHeader className="shrink-0 p-4 pb-3 border-b">
          <DialogTitle>
            {isCreate
              ? t('services.newService', { defaultValue: 'New service' })
              : t('services.editService', { defaultValue: 'Edit service' })}
          </DialogTitle>
          <DialogDescription>
            {isCreate
              ? t('services.dialog.createDescription', {
                  defaultValue: 'Set the basics. You can edit the translation and add availabilities afterwards.',
                })
              : t('services.dialog.editDescription', {
                  defaultValue: 'Edit shared service settings. Use "Edit translation" to change text per language.',
                })}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col min-h-0 flex-1">
            <div className="flex-1 min-h-0 overflow-y-auto px-4 pt-5 pb-4 space-y-3">

              {isCreate && (
                <>
                  <FormField
                    control={form.control} name="name"
                    render={({ field }) => (
                      <FormItem className="space-y-1.5">
                        <FormLabel>{t('services.fields.name', { defaultValue: 'Name' })}</FormLabel>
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
                    ? statusLabels.archived
                    : isActive
                      ? statusLabels.active
                      : statusLabels.draft
                  return (
                    <FormItem className="flex items-center justify-between gap-3 space-y-0">
                      <FormLabel className="w-28 shrink-0">
                        {t('services.fields.status', { defaultValue: 'Status' })}
                      </FormLabel>
                      <div className="flex flex-1 flex-wrap items-center justify-between gap-3">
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
                        <div className="flex items-center gap-2">
                          <FormField
                            control={form.control} name="is_featured"
                            render={({ field: featuredField }) => {
                              const featuredLabel = t('services.fields.featuredLabel', {
                                defaultValue: 'Featured',
                              })
                              const featuredHint = t('services.fields.featuredHint', {
                                defaultValue: 'Show this service first within its category, on the public site and in the admin list.',
                              })
                              return (
                                <Tooltip>
                                  <TooltipTrigger
                                    render={
                                      <Button
                                        type="button"
                                        variant={featuredField.value ? 'default' : 'outline'}
                                        size="sm"
                                        onClick={() => featuredField.onChange(!featuredField.value)}
                                        aria-pressed={featuredField.value}
                                        aria-label={featuredLabel}
                                      >
                                        <Star className={featuredField.value
                                          ? 'mr-1 h-4 w-4 fill-current'
                                          : 'mr-1 h-4 w-4'} />
                                        {featuredLabel}
                                      </Button>
                                    }
                                  />
                                  <TooltipContent side="top">
                                    {featuredHint}
                                  </TooltipContent>
                                </Tooltip>
                              )
                            }}
                          />
                          {isArchived ? (
                            <Button
                              type="button" variant="outline" size="sm"
                              onClick={() => field.onChange('draft')}
                            >
                              <ArchiveRestore className="mr-1 h-4 w-4" />
                              {t('services.status.unarchive', { defaultValue: 'Unarchive' })}
                            </Button>
                          ) : (
                            <Button
                              type="button" variant="outline" size="sm"
                              onClick={() => field.onChange('archived')}
                            >
                              <Archive className="mr-1 h-4 w-4" />
                              {t('services.status.archive', { defaultValue: 'Archive' })}
                            </Button>
                          )}
                        </div>
                      </div>
                    </FormItem>
                  )
                }}
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <FormField
                  control={form.control} name="category"
                  render={({ field }) => (
                    <FormItem className="flex items-center gap-3 space-y-0">
                      <FormLabel className="w-28 shrink-0">
                        {t('services.fields.category', { defaultValue: 'Category' })}
                      </FormLabel>
                      <Select value={field.value} onValueChange={field.onChange}>
                        <FormControl>
                          <SelectTrigger className="flex-1">
                            <SelectValue>
                              {field.value === NO_CATEGORY
                                ? t('services.fields.noCategory', { defaultValue: '(no category)' })
                                : categoryName(
                                    categories.find((c) => c.id === field.value) ?? categories[0],
                                    defaultLocale,
                                  )}
                            </SelectValue>
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value={NO_CATEGORY}>
                            {t('services.fields.noCategory', { defaultValue: '(no category)' })}
                          </SelectItem>
                          {categories.map((c) => (
                            <SelectItem key={c.id} value={c.id}>
                              {categoryName(c, defaultLocale)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control} name="price_type"
                  render={({ field }) => (
                    <FormItem className="flex items-center gap-3 space-y-0">
                      <FormLabel className="w-28 shrink-0">
                        {t('services.fields.priceType', { defaultValue: 'Price type' })}
                      </FormLabel>
                      <Select value={field.value} onValueChange={field.onChange}>
                        <FormControl>
                          <SelectTrigger className="flex-1">
                            <SelectValue>{priceTypeLabels[field.value] ?? priceTypeLabels['']}</SelectValue>
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="">{priceTypeLabels['']}</SelectItem>
                          <SelectItem value="fixed">{priceTypeLabels.fixed}</SelectItem>
                          <SelectItem value="from">{priceTypeLabels.from}</SelectItem>
                          <SelectItem value="free">{priceTypeLabels.free}</SelectItem>
                          <SelectItem value="range">{priceTypeLabels.range}</SelectItem>
                        </SelectContent>
                      </Select>
                    </FormItem>
                  )}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <FormField
                  control={form.control} name="price"
                  render={({ field }) => (
                    <FormItem className="flex items-center gap-3 space-y-0">
                      <FormLabel className="w-28 shrink-0">
                        {watchedPriceType === 'range'
                          ? t('services.fields.priceMin', { defaultValue: 'Price (min)' })
                          : t('services.fields.price', { defaultValue: 'Price' })}
                      </FormLabel>
                      <FormControl>
                        <Input
                          className="flex-1"
                          type="number" step="0.01" min="0" {...field}
                          disabled={watchedPriceType === 'free' || watchedPriceType === ''}
                        />
                      </FormControl>
                    </FormItem>
                  )}
                />
                {watchedPriceType === 'range' ? (
                  <FormField
                    control={form.control} name="price_max"
                    render={({ field }) => (
                      <FormItem className="flex items-center gap-3 space-y-0">
                        <FormLabel className="w-28 shrink-0">
                          {t('services.fields.priceMax', { defaultValue: 'Price (max)' })}
                        </FormLabel>
                        <FormControl>
                          <Input className="flex-1" type="number" step="0.01" min="0" {...field} />
                        </FormControl>
                      </FormItem>
                    )}
                  />
                ) : (
                  <div />
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <FormField
                  control={form.control} name="duration_minutes"
                  render={({ field }) => (
                    <FormItem className="flex items-center gap-3 space-y-0">
                      <FormLabel className="w-28 shrink-0">
                        {t('services.fields.duration', { defaultValue: 'Duration (min)' })}
                      </FormLabel>
                      <FormControl>
                        <Input className="flex-1" type="number" min="0" step="1" {...field} />
                      </FormControl>
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control} name="capacity"
                  render={({ field }) => (
                    <FormItem className="flex items-center gap-3 space-y-0">
                      <FormLabel className="w-28 shrink-0">
                        {t('services.fields.capacity', { defaultValue: 'Capacity' })}
                      </FormLabel>
                      <FormControl>
                        <Input className="flex-1" type="number" min="1" step="1" {...field} />
                      </FormControl>
                    </FormItem>
                  )}
                />
              </div>

            </div>

            <DialogFooter className="!mx-0 !mb-0 shrink-0 border-t">
              <Button type="button" variant="outline" onClick={() => handleDialogOpenChange(false)}>
                {t('common.cancel', { defaultValue: 'Cancel' })}
              </Button>
              <Button type="submit" disabled={form.formState.isSubmitting || (!isCreate && !form.formState.isDirty)}>
                {form.formState.isSubmitting
                  ? t('common.saving', { defaultValue: 'Saving…' })
                  : isCreate
                    ? t('common.create', { defaultValue: 'Create' })
                    : t('common.save', { defaultValue: 'Save' })}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>

      <AlertDialog open={pendingArchive !== null} onOpenChange={(o) => !o && setPendingArchive(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingArchive?.status === 'archived'
                ? t('services.confirmArchiveTitle', { defaultValue: 'Archive this service?' })
                : t('services.confirmUnpublishTitle', { defaultValue: 'Unpublish this service?' })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pendingArchive?.status === 'archived'
                ? t('services.confirmArchiveDescription', {
                    defaultValue: 'The service will be hidden from the public site and moved to archived. You can restore it later.',
                  })
                : t('services.confirmUnpublishDescription', {
                    defaultValue: 'The service will be hidden from the public site and moved to draft. You can publish it again anytime.',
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
                ? t('services.confirmArchiveAction', { defaultValue: 'Archive' })
                : t('services.confirmUnpublishAction', { defaultValue: 'Unpublish' })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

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
