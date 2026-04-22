import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import * as z from 'zod'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import {
  Form, FormControl, FormField, FormItem, FormLabel, FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { createPage, createPageTranslation, deletePage } from '@/lib/pages'
import { displayTitle } from '@/lib/page-tree'
import { usePagesContext } from '../pages-context'

const schema = z.object({
  title: z.string().min(1, 'Title is required').max(255),
})
type FormValues = z.infer<typeof schema>

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Parent page id — if set, the new page is created as its child. */
  parentId?: string | null
}

export function NewPageDialog({ open, onOpenChange, parentId }: Props) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { pages, defaultLocale, refetch } = usePagesContext()
  const [submitting, setSubmitting] = useState(false)
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { title: '' },
  })

  // Reset form when dialog reopens.
  useEffect(() => {
    if (open) form.reset({ title: '' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const parentPage = parentId ? pages.find((p) => p.id === parentId) ?? null : null
  const parentTitle = parentPage ? displayTitle(parentPage, defaultLocale) : null

  const onSubmit = async (values: FormValues) => {
    setSubmitting(true)
    let createdPageId: string | null = null
    try {
      const page = await createPage({
        type: 'page', status: 'draft',
        parent: parentId ?? null,
      })
      createdPageId = page.id
      await createPageTranslation(page.id, {
        locale: defaultLocale,
        title: values.title,
      })
      await refetch()
      toast.success(t('pages.created', { defaultValue: 'Page created' }))
      onOpenChange(false)
      form.reset()
      navigate(`/pages/${page.id}`)
    } catch (err: unknown) {
      if (createdPageId) {
        try { await deletePage(createdPageId) } catch { /* ignore */ }
      }
      const apiErr = err as { slug?: string[]; detail?: string }
      const slugErr = apiErr.slug?.[0]
      toast.error(
        slugErr ?? apiErr.detail ?? t('pages.createError', { defaultValue: 'Could not create page' }),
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
            {parentTitle
              ? t('pages.newChildOf', {
                  parent: parentTitle,
                  defaultValue: 'New child page of "{{parent}}"',
                })
              : t('pages.newPage', { defaultValue: 'New page' })}
          </DialogTitle>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <FormField
              control={form.control}
              name="title"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    {t('pages.fields.title', { defaultValue: 'Title' })} ({defaultLocale})
                  </FormLabel>
                  <FormControl>
                    <Input
                      placeholder={t('pages.fields.titlePlaceholder', {
                        defaultValue: 'e.g. About us',
                      })}
                      autoFocus
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                {t('common.cancel', { defaultValue: 'Cancel' })}
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting
                  ? t('common.saving', { defaultValue: 'Saving…' })
                  : t('common.create', { defaultValue: 'Create' })}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
