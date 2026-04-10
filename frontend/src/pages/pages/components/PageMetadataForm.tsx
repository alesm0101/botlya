import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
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
import { getAvailableParents, slugifyPreview } from '@/lib/page-tree'

interface Props {
  page: Page | null
  allPages: Page[]
  saving: boolean
  canEdit: boolean
  onSubmit: (data: PageWritable) => void
}

export function PageMetadataForm({ page, allPages, saving, canEdit, onSubmit }: Props) {
  const { t } = useTranslation()

  const schema = z.object({
    title: z.string().min(1, t('pages.validation.titleRequired')).max(255),
    subtitle: z.string().max(255),
    parent: z.string(),
    order: z.string(),
    active: z.boolean(),
    meta_title: z.string().max(255),
    meta_description: z.string(),
  })

  type FormValues = z.infer<typeof schema>

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      title: page?.title ?? '',
      subtitle: page?.subtitle ?? '',
      parent: page?.parent != null ? String(page.parent) : 'none',
      order: String(page?.order ?? 0),
      active: page?.active ?? true,
      meta_title: page?.meta_title ?? '',
      meta_description: page?.meta_description ?? '',
    },
  })

  // Reset the form when the loaded page changes (e.g. after first save).
  useEffect(() => {
    form.reset({
      title: page?.title ?? '',
      subtitle: page?.subtitle ?? '',
      parent: page?.parent != null ? String(page.parent) : 'none',
      order: String(page?.order ?? 0),
      active: page?.active ?? true,
      meta_title: page?.meta_title ?? '',
      meta_description: page?.meta_description ?? '',
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page?.id])

  const titleValue = form.watch('title')
  const slugDisplay = page?.slug || slugifyPreview(titleValue || '')

  const parentOptions = getAvailableParents(allPages, page?.id)

  const handleSubmit = (values: FormValues) => {
    const order = Number(values.order) || 0
    onSubmit({
      title: values.title,
      subtitle: values.subtitle,
      parent: values.parent === 'none' ? null : Number(values.parent),
      order: order < 0 ? 0 : order,
      active: values.active,
      meta_title: values.meta_title,
      meta_description: values.meta_description,
    })
  }

  return (
    <Form {...form}>
      <form
        onSubmit={form.handleSubmit(handleSubmit)}
        className="flex flex-col gap-6 rounded-2xl bg-white p-6 ring-1 ring-slate-200"
      >
        <h2 className="text-base font-semibold text-slate-900">
          {t('pages.editor.metadata')}
        </h2>

        <div className="grid gap-4 md:grid-cols-2">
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
                <p className="text-xs text-slate-400">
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
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('pages.fields.parent')}</FormLabel>
                <Select value={field.value} onValueChange={field.onChange} disabled={!canEdit}>
                  <FormControl>
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder={t('pages.fields.noParent')} />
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
            )}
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

          <FormField
            control={form.control}
            name="active"
            render={({ field }) => (
              <FormItem className="md:col-span-2">
                <div className="flex items-center justify-between rounded-lg border border-slate-200 px-4 py-3">
                  <div>
                    <FormLabel className="text-sm font-medium text-slate-900">
                      {t('pages.fields.active')}
                    </FormLabel>
                    <p className="text-xs text-slate-500">{t('pages.fields.activeHint')}</p>
                  </div>
                  <Switch
                    checked={field.value}
                    onCheckedChange={field.onChange}
                    disabled={!canEdit}
                  />
                </div>
              </FormItem>
            )}
          />
        </div>

        <div className="flex flex-col gap-4 rounded-xl bg-slate-50 p-4">
          <h3 className="text-sm font-semibold text-slate-900">{t('pages.editor.seo')}</h3>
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
          <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-slate-400">
            <span>
              <Label className="text-xs text-slate-400">ID:</Label> {page.id}
            </span>
            <span>
              <Label className="text-xs text-slate-400">{t('pages.fields.createdAt')}:</Label>{' '}
              {new Date(page.created_at).toLocaleString()}
            </span>
            <span>
              <Label className="text-xs text-slate-400">{t('pages.fields.updatedAt')}:</Label>{' '}
              {new Date(page.updated_at).toLocaleString()}
            </span>
          </div>
        )}

        {canEdit && (
          <div className="flex justify-end">
            <Button type="submit" disabled={saving}>
              {saving
                ? t('pages.editor.saving')
                : page
                  ? t('pages.editor.save')
                  : t('pages.editor.create')}
            </Button>
          </div>
        )}
      </form>
    </Form>
  )
}
