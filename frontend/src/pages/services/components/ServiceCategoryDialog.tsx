import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import * as z from 'zod'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { Form } from '@/components/ui/form'
import {
  createServiceCategory, createServiceCategoryTranslation,
  deleteServiceCategory, updateServiceCategoryTranslation,
  type ServiceCategory,
} from '@/lib/services'
import { TitleSlugFields } from '@/components/forms/TitleSlugFields'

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
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent className="cmp-service-category-dialog sm:max-w-md">
        {open && (
          <ServiceCategoryDialogBody
            onClose={onClose}
            mode={mode}
            defaultLocale={defaultLocale}
            onSaved={onSaved}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

type BodyProps = Omit<Props, 'open'>

function ServiceCategoryDialogBody({ onClose, mode, defaultLocale, onSaved }: BodyProps) {
  const { t } = useTranslation()
  const isCreate = mode.kind === 'create'

  const targetTranslation = mode.kind === 'edit'
    ? mode.category.translations.find((tr) => tr.locale === mode.targetLocale) ?? null
    : null

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: isCreate
      ? { name: '', slug: '' }
      : { name: targetTranslation?.name ?? '', slug: targetTranslation?.slug ?? '' },
  })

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
    <>
      <DialogHeader className="cmp-service-category-dialog-body">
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
          <TitleSlugFields
            sourceName="name"
            sourceLabel={t('serviceCategories.fields.name', { defaultValue: 'Name' })}
            slugPlaceholder="auto-from-name"
            regenerateAriaLabel={t('serviceCategories.regenerateSlug', { defaultValue: 'Regenerate slug from name' })}
            autoSlugify={isCreate}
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
    </>
  )
}
