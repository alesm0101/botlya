import { useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import * as z from 'zod'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import {
  Form, FormControl, FormField, FormItem, FormLabel, FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import {
  createServiceCategory, createServiceCategoryTranslation,
  deleteServiceCategory, updateServiceCategoryTranslation,
  type ServiceCategory,
} from '@/lib/services'
import { slugify } from '@/lib/utils'

const schema = z.object({
  name: z.string().min(1, 'Name is required').max(255),
  slug: z.string().regex(/^[a-z0-9-]*$/, 'Only lowercase letters, numbers and hyphens').max(255),
})
type FormValues = z.infer<typeof schema>

type Mode =
  | { kind: 'create' }
  | { kind: 'edit'; category: ServiceCategory; targetLocale: string }

interface Props {
  open: boolean
  onClose: () => void
  mode: Mode
  defaultLocale: string
  onSaved: () => void
}

export function ServiceCategoryDialog({ open, onClose, mode, defaultLocale, onSaved }: Props) {
  const { t } = useTranslation()
  const isCreate = mode.kind === 'create'

  const targetTranslation = mode.kind === 'edit'
    ? mode.category.translations.find((tr) => tr.locale === mode.targetLocale) ?? null
    : null

  const initial: FormValues = isCreate
    ? { name: '', slug: '' }
    : { name: targetTranslation?.name ?? '', slug: targetTranslation?.slug ?? '' }

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: initial,
  })

  useEffect(() => {
    if (open) form.reset(initial)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode])

  const persist = async (values: FormValues) => {
    if (isCreate) {
      let createdId: string | null = null
      try {
        const created = await createServiceCategory()
        createdId = created.id
        await createServiceCategoryTranslation(created.id, {
          locale: defaultLocale,
          name: values.name,
          slug: values.slug || undefined,
        })
        onSaved()
        toast.success(t('serviceCategories.created', { defaultValue: 'Category created' }))
        onClose()
      } catch (err: unknown) {
        if (createdId) { try { await deleteServiceCategory(createdId) } catch { /* ignore */ } }
        const apiErr = err as { slug?: string[]; detail?: string }
        toast.error(apiErr.slug?.[0] ?? apiErr.detail ?? t('common.saveError', { defaultValue: 'Could not save' }))
      }
      return
    }

    try {
      await updateServiceCategoryTranslation(mode.category.id, mode.targetLocale, {
        name: values.name,
        slug: values.slug,
      })
      onSaved()
      toast.success(t('common.saved', { defaultValue: 'Saved' }))
      onClose()
    } catch (err: unknown) {
      const apiErr = err as { slug?: string[]; detail?: string }
      toast.error(apiErr.slug?.[0] ?? apiErr.detail ?? t('common.saveError', { defaultValue: 'Could not save' }))
    }
  }

  const localeLabel = mode.kind === 'edit' ? mode.targetLocale.toUpperCase() : defaultLocale.toUpperCase()
  const title = isCreate
    ? t('serviceCategories.newCategory', { defaultValue: 'New category' })
    : t('serviceCategories.editTranslation', {
        locale: localeLabel,
        defaultValue: 'Edit category — {{locale}}',
      })

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {isCreate
              ? t('serviceCategories.createHint', { defaultValue: 'Create a category in the workspace default language. Translations can be added later.' })
              : t('serviceCategories.editHint', {
                  locale: localeLabel,
                  defaultValue: 'Edit the {{locale}} translation. Other locales are managed separately.',
                })}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(persist)} className="space-y-3">
            <FormField
              control={form.control} name="name"
              render={({ field }) => (
                <FormItem className="space-y-1.5">
                  <FormLabel>{t('serviceCategories.fields.name', { defaultValue: 'Name' })}</FormLabel>
                  <FormControl>
                    <Input
                      autoFocus
                      {...field}
                      onChange={(e) => {
                        field.onChange(e)
                        if (isCreate && !form.getValues('slug')) {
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
                      aria-label={t('serviceCategories.regenerateSlug', { defaultValue: 'Regenerate slug from name' })}
                    >
                      <RefreshCw className="h-4 w-4" />
                    </Button>
                  </div>
                  <FormMessage />
                </FormItem>
              )}
            />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>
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
    </Dialog>
  )
}
