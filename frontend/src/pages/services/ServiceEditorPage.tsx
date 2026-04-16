import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams } from 'react-router'
import { z } from 'zod'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { toast } from 'sonner'
import {
  Calendar,
  FileText,
  Layers,
  List,
  MessageSquare,
  Sparkles,
  Star,
  Type,
} from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { MobileBreadcrumbBar } from '@/components/layout/Breadcrumb'
import { BlockListEditor } from '@/components/blocks/BlockListEditor'
import type { Block, BlockTypeConfig } from '@/components/blocks/types'
import { canEdit } from '@/lib/permissions'
import { useAuthStore } from '@/stores/auth'
import {
  createService,
  createServiceBlock,
  deleteServiceBlock,
  getService,
  updateService,
  updateServiceBlock,
  type Service,
  type ServiceBlock as ServiceBlockType,
} from '@/lib/services'

const SERVICE_BLOCK_TYPES: BlockTypeConfig[] = [
  { type: 'hero', label: 'Hero', icon: Sparkles },
  { type: 'text', label: 'Text', icon: Type },
  { type: 'gallery', label: 'Gallery', icon: Layers },
  { type: 'highlights', label: 'Highlights', icon: List },
  { type: 'booking_cta', label: 'Booking CTA', icon: Calendar },
  { type: 'faq', label: 'FAQ', icon: MessageSquare },
  { type: 'testimonials', label: 'Testimonials', icon: Star },
]

const serviceSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  price: z.string().optional(),
  duration_minutes: z.coerce.number().int().positive(),
  buffer_minutes: z.coerce.number().int().min(0).optional(),
  capacity: z.coerce.number().int().positive().optional(),
  auto_confirm: z.boolean().optional(),
  meta_title: z.string().optional(),
  meta_description: z.string().optional(),
})

type ServiceFormValues = z.infer<typeof serviceSchema>

export function ServiceEditorPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { id } = useParams<{ id: string }>()
  const isNew = id === undefined || id === 'new'
  const serviceId = isNew ? null : Number(id)

  const user = useAuthStore((s) => s.user)
  const editAllowed = canEdit(user)

  const [service, setService] = useState<Service | null>(null)
  const [blocks, setBlocks] = useState<ServiceBlockType[]>([])
  const [loading, setLoading] = useState(!isNew)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const form = useForm<ServiceFormValues>({
    resolver: zodResolver(serviceSchema),
    defaultValues: {
      name: '',
      description: '',
      price: '',
      duration_minutes: 30,
      buffer_minutes: 0,
      capacity: 1,
      auto_confirm: true,
      meta_title: '',
      meta_description: '',
    },
  })

  useEffect(() => {
    if (isNew || serviceId == null) return
    let cancelled = false
    setLoading(true)
    getService(serviceId)
      .then((data) => {
        if (cancelled) return
        setService(data)
        setBlocks(data.blocks ?? [])
        form.reset({
          name: data.name,
          description: data.description,
          price: data.price ?? '',
          duration_minutes: data.duration_minutes,
          buffer_minutes: data.buffer_minutes,
          capacity: data.capacity,
          auto_confirm: data.auto_confirm,
          meta_title: data.meta_title,
          meta_description: data.meta_description,
        })
      })
      .catch(() => {
        if (!cancelled) setError(t('services.errors.load', { defaultValue: 'Could not load service' }))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => { cancelled = true }
  }, [serviceId, isNew, form, t])

  const onSubmit = async (data: ServiceFormValues) => {
    setSaving(true)
    setError(null)
    try {
      const payload = {
        ...data,
        price: data.price || null,
      }
      if (isNew) {
        const created = await createService(payload)
        toast.success(t('services.toasts.created', { defaultValue: 'Service created' }))
        navigate(`/services/${created.id}`, { replace: true })
      } else {
        const updated = await updateService(serviceId!, payload)
        setService(updated)
        toast.success(t('services.toasts.saved', { defaultValue: 'Service saved' }))
      }
    } catch (err: unknown) {
      const apiError = err as { detail?: string }
      setError(apiError.detail ?? t('services.errors.save', { defaultValue: 'Could not save service' }))
      toast.error(apiError.detail ?? t('services.errors.save', { defaultValue: 'Could not save service' }))
    } finally {
      setSaving(false)
    }
  }

  const blockApi = serviceId
    ? {
        create: (data: { block_type: string; content?: Record<string, unknown>; order?: number }, image?: File | null) =>
          createServiceBlock(serviceId, data, image),
        update: (blockId: number, data: { block_type?: string; content?: Record<string, unknown>; order?: number }, image?: File | null) =>
          updateServiceBlock(serviceId, blockId, data, image),
        remove: (blockId: number) => deleteServiceBlock(serviceId, blockId),
      }
    : null

  const handleEditBlock = (_block: Block | null, _blockType: string) => {
    // TODO: open block edit sheet (Phase 6 follow-up)
    toast.info(t('services.toasts.blockEditSoon', { defaultValue: 'Block editor coming soon' }))
  }

  return (
    <div>
      <MobileBreadcrumbBar />
      <div className="flex flex-col gap-6 p-6 lg:p-8">
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-semibold text-slate-900">
            {isNew
              ? t('services.editor.newTitle', { defaultValue: 'New service' })
              : service?.name ?? t('services.editor.editTitle', { defaultValue: 'Edit service' })}
          </h1>
          <Button variant="outline" onClick={() => navigate('/services')}>
            {t('services.editor.back', { defaultValue: 'Back' })}
          </Button>
        </div>

        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {loading ? (
          <div className="flex flex-col gap-4">
            <Skeleton className="h-72 w-full rounded-2xl" />
            <Skeleton className="h-64 w-full rounded-2xl" />
          </div>
        ) : (
          <Tabs defaultValue="metadata">
            <TabsList>
              <TabsTrigger value="metadata">
                <FileText className="mr-1.5 h-4 w-4" />
                {t('services.editor.tabs.metadata', { defaultValue: 'Details' })}
              </TabsTrigger>
              {!isNew && (
                <TabsTrigger value="blocks">
                  <Layers className="mr-1.5 h-4 w-4" />
                  {t('services.editor.tabs.blocks', { defaultValue: 'Blocks' })}
                </TabsTrigger>
              )}
            </TabsList>

            <TabsContent value="metadata" className="mt-4">
              <Card className="p-6">
                <Form {...form}>
                  <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-4">
                    <div className="grid gap-4 sm:grid-cols-2">
                      <FormField
                        control={form.control}
                        name="name"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>{t('services.fields.name', { defaultValue: 'Name' })}</FormLabel>
                            <FormControl>
                              <Input {...field} disabled={!editAllowed} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name="price"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>{t('services.fields.price', { defaultValue: 'Price' })}</FormLabel>
                            <FormControl>
                              <Input {...field} type="number" step="0.01" placeholder="0.00" disabled={!editAllowed} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>
                    <FormField
                      control={form.control}
                      name="description"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{t('services.fields.description', { defaultValue: 'Description' })}</FormLabel>
                          <FormControl>
                            <Textarea {...field} rows={3} disabled={!editAllowed} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <div className="grid gap-4 sm:grid-cols-3">
                      <FormField
                        control={form.control}
                        name="duration_minutes"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>{t('services.fields.duration', { defaultValue: 'Duration (min)' })}</FormLabel>
                            <FormControl>
                              <Input {...field} type="number" disabled={!editAllowed} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name="buffer_minutes"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>{t('services.fields.buffer', { defaultValue: 'Buffer (min)' })}</FormLabel>
                            <FormControl>
                              <Input {...field} type="number" disabled={!editAllowed} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name="capacity"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>{t('services.fields.capacity', { defaultValue: 'Capacity' })}</FormLabel>
                            <FormControl>
                              <Input {...field} type="number" disabled={!editAllowed} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <FormField
                        control={form.control}
                        name="meta_title"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>{t('services.fields.metaTitle', { defaultValue: 'SEO title' })}</FormLabel>
                            <FormControl>
                              <Input {...field} disabled={!editAllowed} />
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
                            <FormLabel>{t('services.fields.metaDescription', { defaultValue: 'SEO description' })}</FormLabel>
                            <FormControl>
                              <Input {...field} disabled={!editAllowed} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>
                    {editAllowed && (
                      <div className="flex justify-end pt-2">
                        <Button type="submit" disabled={saving}>
                          {saving
                            ? t('services.editor.saving', { defaultValue: 'Saving...' })
                            : isNew
                              ? t('services.editor.create', { defaultValue: 'Create service' })
                              : t('services.editor.save', { defaultValue: 'Save changes' })}
                        </Button>
                      </div>
                    )}
                  </form>
                </Form>
              </Card>
            </TabsContent>

            {!isNew && blockApi && (
              <TabsContent value="blocks" className="mt-4">
                <Card className="p-6">
                  <BlockListEditor
                    blocks={blocks as Block[]}
                    blockTypes={SERVICE_BLOCK_TYPES}
                    api={blockApi}
                    canEdit={editAllowed}
                    onChange={(updated) => setBlocks(updated as ServiceBlockType[])}
                    onEditBlock={handleEditBlock}
                  />
                </Card>
              </TabsContent>
            )}
          </Tabs>
        )}
      </div>
    </div>
  )
}
