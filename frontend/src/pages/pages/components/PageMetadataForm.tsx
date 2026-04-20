import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import type { Page, PageWritable } from '@/lib/pages'
import { listServices, type Service } from '@/lib/services'
import { getAvailableParents, slugifyPreview } from '@/lib/page-tree'

interface Props {
  page: Page | null
  allPages: Page[]
  saving: boolean
  canEdit: boolean
  /** When creating a new page, preselect this id as the parent. */
  initialParentId?: number | null
  onSubmit: (data: PageWritable) => void
  /** Called when the form's dirty state changes. */
  onDirtyChange?: (dirty: boolean) => void
  /** When true, remove the card wrapper (used inside a Dialog). */
  bare?: boolean
  /** Render slot for external footer (e.g. DialogFooter). Receives submit handler and isDirty. */
  renderFooter?: (props: { onSubmit: () => void; isDirty: boolean; saving: boolean }) => React.ReactNode
}

export function PageMetadataForm({
  page,
  allPages,
  saving,
  canEdit,
  initialParentId,
  onSubmit,
  onDirtyChange,
  bare,
  renderFooter,
}: Props) {
  const { t } = useTranslation()

  const schema = z.object({
    type: z.enum(['page', 'service']),
    linked_service: z.string(),
    title: z.string().min(1, t('pages.validation.titleRequired')).max(255),
    subtitle: z.string().max(255),
    parent: z.string(),
    order: z.string(),
    meta_title: z.string().max(255),
    meta_description: z.string(),
  }).refine(
    (data) => data.type !== 'service' || data.linked_service !== 'none',
    { message: t('pages.validation.serviceRequired', { defaultValue: 'Service required for type=service' }), path: ['linked_service'] },
  )

  type FormValues = z.infer<typeof schema>

  const initialParent = (() => {
    if (page?.parent != null) return String(page.parent)
    if (initialParentId != null) return String(initialParentId)
    return 'none'
  })()

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      type: page?.type ?? 'page',
      linked_service: page?.linked_service != null ? String(page.linked_service) : 'none',
      title: page?.title ?? '',
      subtitle: page?.subtitle ?? '',
      parent: initialParent,
      order: String(page?.order ?? 0),
      meta_title: page?.meta_title ?? '',
      meta_description: page?.meta_description ?? '',
    },
  })

  const [services, setServices] = useState<Service[]>([])
  useEffect(() => {
    listServices(page?.locale).then(setServices).catch(() => {})
  }, [page?.locale])

  // Reset the form when the loaded page changes (e.g. after first save) or when
  // the initial parent (from URL query string) changes.
  useEffect(() => {
    form.reset({
      type: page?.type ?? 'page',
      linked_service: page?.linked_service != null ? String(page.linked_service) : 'none',
      title: page?.title ?? '',
      subtitle: page?.subtitle ?? '',
      parent: initialParent,
      order: String(page?.order ?? 0),
      meta_title: page?.meta_title ?? '',
      meta_description: page?.meta_description ?? '',
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page?.id, initialParentId])

  const titleValue = form.watch('title')
  const slugDisplay = page?.slug || slugifyPreview(titleValue || '')

  // Notify parent when dirty state changes.
  const isDirty = form.formState.isDirty
  useEffect(() => {
    onDirtyChange?.(isDirty)
  }, [isDirty, onDirtyChange])

  const parentOptions = getAvailableParents(allPages, page?.id)

  const handleSubmit = (values: FormValues) => {
    const order = Number(values.order) || 0
    onSubmit({
      type: values.type,
      linked_service: values.linked_service === 'none' ? null : Number(values.linked_service),
      title: values.title,
      subtitle: values.subtitle,
      parent: values.parent === 'none' ? null : Number(values.parent),
      order: order < 0 ? 0 : order,
      meta_title: values.meta_title,
      meta_description: values.meta_description,
    })
  }

  const triggerSubmit = () => form.handleSubmit(handleSubmit)()

  return (
    <Form {...form}>
      <form
        id="page-metadata-form"
        onSubmit={form.handleSubmit(handleSubmit)}
        className={bare ? 'flex flex-col gap-6' : 'flex flex-col gap-6 rounded-2xl bg-card p-6 border border-border'}
      >
        {!bare && (
          <h2 className="text-base font-semibold text-foreground">
            {t('pages.editor.metadata')}
          </h2>
        )}

        <div className="grid gap-4 md:grid-cols-2">
          <FormField
            control={form.control}
            name="type"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('pages.fields.type', { defaultValue: 'Page type' })}</FormLabel>
                <Select value={field.value} onValueChange={field.onChange} disabled={!canEdit}>
                  <FormControl>
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    <SelectItem value="page">{t('pages.types.page', { defaultValue: 'Page' })}</SelectItem>
                    <SelectItem value="service">{t('pages.types.service', { defaultValue: 'Service page' })}</SelectItem>
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )}
          />
          {form.watch('type') === 'service' && (
            <FormField
              control={form.control}
              name="linked_service"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('pages.fields.linkedService', { defaultValue: 'Linked service' })}</FormLabel>
                  <Select value={field.value} onValueChange={field.onChange} disabled={!canEdit}>
                    <FormControl>
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder={t('pages.fields.selectService', { defaultValue: 'Select a service…' })} />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="none">—</SelectItem>
                      {services.map((s) => (
                        <SelectItem key={s.id} value={String(s.id)}>
                          {s.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
          )}
          <FormField
            control={form.control}
            name="title"
            render={({ field }) => (
              <FormItem className="md:col-span-2">
                <FormLabel>{t('pages.fields.title')}</FormLabel>
                <FormControl>
                  <Input
                    placeholder={t('pages.fields.titlePlaceholder')}
                    disabled={!canEdit}
                    {...field}
                  />
                </FormControl>
                <p className="text-xs text-muted-foreground">
                  {t('pages.fields.slugPreview')}: <span className="font-mono">{slugDisplay || '—'}</span>
                </p>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="subtitle"
            render={({ field }) => (
              <FormItem className="md:col-span-2">
                <FormLabel>{t('pages.fields.subtitle')}</FormLabel>
                <FormControl>
                  <Input disabled={!canEdit} {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="parent"
            render={({ field }) => {
              const renderSelectedLabel = (value: unknown) => {
                if (value === 'none' || value == null) return t('pages.fields.noParent')
                const found = parentOptions.find((p) => String(p.id) === String(value))
                return found?.title ?? t('pages.fields.noParent')
              }
              return (
                <FormItem>
                  <FormLabel>{t('pages.fields.parent')}</FormLabel>
                  <Select value={field.value} onValueChange={field.onChange} disabled={!canEdit}>
                    <FormControl>
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder={t('pages.fields.noParent')}>
                          {renderSelectedLabel}
                        </SelectValue>
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="none">{t('pages.fields.noParent')}</SelectItem>
                      {parentOptions.map((p) => (
                        <SelectItem key={p.id} value={String(p.id)}>
                          {p.title}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )
            }}
          />

          <FormField
            control={form.control}
            name="order"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('pages.fields.order')}</FormLabel>
                <FormControl>
                  <Input type="number" min={0} disabled={!canEdit} {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

        </div>

        <div className="flex flex-col gap-4 rounded-xl bg-background p-4">
          <h3 className="text-sm font-semibold text-foreground">{t('pages.editor.seo')}</h3>
          <div className="grid gap-4">
            <FormField
              control={form.control}
              name="meta_title"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('pages.fields.metaTitle')}</FormLabel>
                  <FormControl>
                    <Input disabled={!canEdit} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="meta_description"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('pages.fields.metaDescription')}</FormLabel>
                  <FormControl>
                    <Textarea rows={3} disabled={!canEdit} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>
        </div>

        {page && (
          <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-muted-foreground">
            <span>
              <Label className="text-xs text-muted-foreground">ID:</Label> {page.id}
            </span>
            <span>
              <Label className="text-xs text-muted-foreground">{t('pages.fields.createdAt')}:</Label>{' '}
              {new Date(page.created_at).toLocaleString()}
            </span>
            <span>
              <Label className="text-xs text-muted-foreground">{t('pages.fields.updatedAt')}:</Label>{' '}
              {new Date(page.updated_at).toLocaleString()}
            </span>
          </div>
        )}

        {canEdit && !renderFooter && (
          <div className="flex justify-end">
            <Button type="submit" disabled={saving || !form.formState.isDirty}>
              {saving
                ? t('pages.editor.saving')
                : page
                  ? t('pages.editor.save')
                  : t('pages.editor.create')}
            </Button>
          </div>
        )}
      </form>
      {renderFooter?.({ onSubmit: triggerSubmit, isDirty: form.formState.isDirty, saving })}
    </Form>
  )
}
