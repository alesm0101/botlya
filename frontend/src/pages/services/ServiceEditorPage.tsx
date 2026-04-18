import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { z } from 'zod'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { toast } from 'sonner'
import {
  Calendar,
  FileText,
  Globe,
  Layers,
  List,
  MessageSquare,
  Pencil,
  Plus,
  Sparkles,
  Star,
  Type,
} from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { MobileBreadcrumbBar } from '@/components/layout/Breadcrumb'
import { LocaleSwitcher } from '@/components/LocaleSwitcher'
import { BlockListEditor } from '@/components/blocks/BlockListEditor'
import type { Block, BlockTypeConfig } from '@/components/blocks/types'
import { canEdit } from '@/lib/permissions'
import { useAuthStore } from '@/stores/auth'
import { useActiveWorkspace } from '@/stores/workspace'
import {
  createService,
  createServiceBlock,
  createServiceCategory,
  deleteServiceBlock,
  getService,
  getServiceTranslations,
  listServiceCategories,
  translateService,

  updateService,
  updateServiceBlock,
  type Service,
  type ServiceBlock as ServiceBlockType,
  type ServiceCategory,
  type ServiceStatus,
} from '@/lib/services'
import { ServiceBlockEditorSheet } from './ServiceBlockEditorSheet'

const SERVICE_BLOCK_TYPES: BlockTypeConfig[] = [
  { type: 'hero', label: 'Hero', icon: Sparkles },
  { type: 'text', label: 'Text', icon: Type },
  { type: 'gallery', label: 'Gallery', icon: Layers },
  { type: 'highlights', label: 'Highlights', icon: List },
  { type: 'booking_cta', label: 'Booking CTA', icon: Calendar },
  { type: 'faq', label: 'FAQ', icon: MessageSquare },
  { type: 'testimonials', label: 'Testimonials', icon: Star },
]

const STATUS_OPTIONS: { value: ServiceStatus; labelKey: string; variant: 'default' | 'secondary' | 'outline' }[] = [
  { value: 'draft', labelKey: 'services.status.draft', variant: 'secondary' },
  { value: 'active', labelKey: 'services.status.active', variant: 'default' },
  { value: 'archived', labelKey: 'services.status.archived', variant: 'outline' },
]

const serviceSchema = z.object({
  name: z.string().min(1),
  slug: z.string().regex(/^[a-z0-9-]*$/, { message: 'Only lowercase letters, numbers and hyphens' }).optional(),
  subtitle: z.string().optional(),
  description: z.string().optional(),
  short_description: z.string().max(300).optional(),
  price: z.string().optional(),
  price_max: z.string().optional(),
  price_type: z.enum(['fixed', 'from', 'free', 'range', '__none__']).optional(),
  duration_minutes: z.union([z.coerce.number().int().positive(), z.literal('').transform(() => null), z.null()]).optional(),
  buffer_minutes: z.union([z.coerce.number().int().min(0), z.literal('').transform(() => null), z.null()]).optional(),
  capacity: z.union([z.coerce.number().int().positive(), z.literal('').transform(() => null), z.null()]).optional(),
  auto_confirm: z.boolean().optional(),
  category: z.coerce.number().nullable().optional(),
  meta_title: z.string().optional(),
  meta_description: z.string().optional(),
})

type ServiceFormValues = z.infer<typeof serviceSchema>

export function ServiceEditorPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { id } = useParams<{ id: string }>()
  const [searchParams] = useSearchParams()
  const isNew = id === undefined || id === 'new'
  const serviceId = isNew ? null : Number(id)
  const newLocale = searchParams.get('locale')
  const newTranslationGroup = searchParams.get('translation_group')

  const user = useAuthStore((s) => s.user)
  const editAllowed = canEdit(user)
  const workspace = useActiveWorkspace()

  const [service, setService] = useState<Service | null>(null)
  const [blocks, setBlocks] = useState<ServiceBlockType[]>([])
  const [editing, setEditing] = useState(isNew)
  const [prevIsNew, setPrevIsNew] = useState(isNew)
  if (isNew !== prevIsNew) {
    setPrevIsNew(isNew)
    if (isNew) setEditing(true)
  }
  const [categories, setCategories] = useState<ServiceCategory[]>([])
  const [loading, setLoading] = useState(!isNew)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [editingBlock, setEditingBlock] = useState<{ block: Block | null; type: string } | null>(null)
  const [blockSaving, setBlockSaving] = useState(false)

  const [pendingSubmit, setPendingSubmit] = useState<ServiceFormValues | null>(null)
  const [newCategoryOpen, setNewCategoryOpen] = useState(false)
  const [newCategoryName, setNewCategoryName] = useState('')
  const [categoryCreating, setCategoryCreating] = useState(false)

  const form = useForm<ServiceFormValues>({
    resolver: zodResolver(serviceSchema),
    defaultValues: {
      name: '',
      slug: '',
      subtitle: '',
      description: '',
      short_description: '',
      price: '',
      price_max: '',
      price_type: '__none__',
      duration_minutes: '' as unknown as number,
      buffer_minutes: '' as unknown as number,
      capacity: '' as unknown as number,
      auto_confirm: true,
      category: null,
      meta_title: '',
      meta_description: '',
    },
  })

  useEffect(() => {
    listServiceCategories().then(setCategories).catch(() => {})
  }, [])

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
          slug: data.slug,
          subtitle: data.subtitle,
          description: data.description,
          short_description: data.short_description,
          price: data.price ?? '',
          price_max: data.price_max ?? '',
          price_type: data.price_type || '__none__',
          duration_minutes: data.duration_minutes,
          buffer_minutes: data.buffer_minutes ?? ('' as unknown as number),
          capacity: data.capacity ?? ('' as unknown as number),
          auto_confirm: data.auto_confirm,
          category: data.category,
          meta_title: data.meta_title,
          meta_description: data.meta_description,
        })
      })
      .catch(() => {
        if (!cancelled) setError(t('services.errors.load'))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => { cancelled = true }
  }, [serviceId, isNew, form, t])

  const onSubmit = (data: ServiceFormValues) => {
    if (!isNew && service && data.slug && data.slug !== service.slug) {
      setPendingSubmit(data)
      return
    }
    doSave(data)
  }

  const doSave = async (data: ServiceFormValues) => {
    setPendingSubmit(null)
    setSaving(true)
    setError(null)
    try {
      const payload = {
        ...data,
        price: data.price || null,
        price_max: data.price_max || null,
        price_type: data.price_type === '__none__' ? '' : data.price_type,
        duration_minutes: data.duration_minutes || null,
        buffer_minutes: data.buffer_minutes || null,
        capacity: data.capacity || null,
      }
      if (isNew) {
        if (newLocale) payload.locale = newLocale
        if (newTranslationGroup) payload.translation_group = newTranslationGroup
        const created = await createService(payload)
        toast.success(t('services.toasts.created'))
        navigate(`/services/${created.id}`, { replace: true })
      } else {
        const updated = await updateService(serviceId!, payload)
        setService(updated)
        setEditing(false)
        toast.success(t('services.toasts.saved'))
      }
    } catch (err: unknown) {
      const apiError = err as { detail?: string }
      setError(apiError.detail ?? t('services.errors.save'))
      toast.error(apiError.detail ?? t('services.errors.save'))
    } finally {
      setSaving(false)
    }
  }

  const handleStatusChange = async (status: ServiceStatus) => {
    if (!serviceId || !service) return
    try {
      const updated = await updateService(serviceId, { status })
      setService(updated)
      toast.success(t('services.toasts.saved'))
    } catch {
      toast.error(t('services.errors.save'))
    }
  }

  const handleCreateCategory = async () => {
    if (!newCategoryName.trim()) return
    setCategoryCreating(true)
    try {
      const cat = await createServiceCategory(newCategoryName.trim())
      setCategories((prev) => [...prev, cat])
      form.setValue('category', cat.id)
      setNewCategoryOpen(false)
      setNewCategoryName('')
      toast.success(t('services.toasts.categoryCreated', { defaultValue: 'Category created' }))
    } catch {
      toast.error(t('services.errors.categoryCreate', { defaultValue: 'Could not create category' }))
    } finally {
      setCategoryCreating(false)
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

  const handleEditBlock = (block: Block | null, blockType: string) => {
    setEditingBlock({ block, type: blockType })
  }

  const handleBlockSave = async (
    data: { block_type: string; content: Record<string, unknown>; order: number },
    image: File | null,
  ) => {
    if (!blockApi) return
    setBlockSaving(true)
    try {
      if (editingBlock?.block) {
        const updated = await blockApi.update(editingBlock.block.id, data, image)
        setBlocks((prev) => prev.map((b) => (b.id === updated.id ? updated : b)))
        toast.success(t('blocks.toasts.saved', { defaultValue: 'Block saved' }))
      } else {
        const maxOrder = blocks.length > 0 ? Math.max(...blocks.map((b) => b.order)) + 1 : 0
        const created = await blockApi.create({ ...data, order: maxOrder }, image)
        setBlocks((prev) => [...prev, created])
        toast.success(t('blocks.toasts.created', { defaultValue: 'Block added' }))
      }
      setEditingBlock(null)
    } catch {
      toast.error(t('blocks.errors.save', { defaultValue: 'Could not save block' }))
    } finally {
      setBlockSaving(false)
    }
  }

  return (
    <div>
      <MobileBreadcrumbBar />
      <div className="flex flex-col gap-6 p-6 lg:p-8">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-semibold text-foreground">
              {isNew ? t('services.editor.newTitle') : service?.name ?? t('services.editor.editTitle')}
            </h1>
            <Badge variant="outline" className="gap-1 text-xs uppercase">
              <Globe className="h-3 w-3" />
              {newLocale || service?.locale || workspace?.default_locale || 'es'}
            </Badge>
          </div>
          <div className="flex items-center gap-3">
            {!isNew && service && (
              <Select value={service.status} onValueChange={(v) => handleStatusChange(v as ServiceStatus)}>
                <SelectTrigger className="w-32">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STATUS_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      <Badge variant={opt.variant} className="pointer-events-none">
                        {t(opt.labelKey)}
                      </Badge>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            {!isNew && service && (
              <LocaleSwitcher
                currentLocale={service.locale}
                translationGroup={service.translation_group}
                fetchTranslations={() => getServiceTranslations(serviceId!)}
                buildEditUrl={(id) => `/services/${id}`}
                translate={(locale, skip) => translateService(serviceId!, locale, skip)}
              />
            )}
            <Button variant="outline" onClick={() => navigate('/services')} className="hidden sm:inline-flex">
              {t('services.editor.back')}
            </Button>
          </div>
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
                {t('services.editor.tabs.metadata')}
              </TabsTrigger>
              <TabsTrigger value="blocks" disabled={isNew}>
                <Layers className="mr-1.5 h-4 w-4" />
                {t('services.editor.tabs.blocks')}
              </TabsTrigger>
            </TabsList>

            <TabsContent value="metadata" className="mt-4">
              {!editing && service ? (
                <Card className="p-6">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-semibold text-foreground">
                      {t('services.editor.tabs.metadata')}
                    </h2>
                    {editAllowed && (
                      <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                        <Pencil className="mr-1.5 h-3.5 w-3.5" />
                        {t('services.edit')}
                      </Button>
                    )}
                  </div>
                  <div className="mt-4 grid gap-4 sm:grid-cols-2">
                    <div>
                      <p className="text-xs text-muted-foreground">{t('services.fields.name')}</p>
                      <p className="text-sm font-medium text-foreground">{service.name}</p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Slug</p>
                      <p className="text-sm font-medium text-foreground">{service.slug || '—'}</p>
                    </div>
                    {service.subtitle && (
                      <div className="sm:col-span-2">
                        <p className="text-xs text-muted-foreground">{t('services.fields.subtitle')}</p>
                        <p className="text-sm text-foreground">{service.subtitle}</p>
                      </div>
                    )}
                    {service.short_description && (
                      <div className="sm:col-span-2">
                        <p className="text-xs text-muted-foreground">{t('services.fields.shortDescription')}</p>
                        <p className="text-sm text-foreground">{service.short_description}</p>
                      </div>
                    )}
                    {service.description && (
                      <div className="sm:col-span-2">
                        <p className="text-xs text-muted-foreground">{t('services.fields.description')}</p>
                        <p className="whitespace-pre-wrap text-sm text-foreground">{service.description}</p>
                      </div>
                    )}
                    {service.price_type && (
                      <div>
                        <p className="text-xs text-muted-foreground">{t('services.fields.priceType')}</p>
                        <p className="text-sm font-medium text-foreground">
                          {t(`services.priceTypes.${service.price_type}`)}
                          {service.price && ` — $${service.price}`}
                          {service.price_type === 'range' && service.price_max && ` – $${service.price_max}`}
                        </p>
                      </div>
                    )}
                    {service.duration_minutes && (
                      <div>
                        <p className="text-xs text-muted-foreground">{t('services.fields.duration')}</p>
                        <p className="text-sm text-foreground">{service.duration_minutes} min</p>
                      </div>
                    )}
                    {(service.meta_title || service.meta_description) && (
                      <div className="sm:col-span-2 border-t border-border pt-3">
                        <p className="mb-2 text-xs font-medium text-muted-foreground">SEO</p>
                        <div className="grid gap-2 sm:grid-cols-2">
                          {service.meta_title && (
                            <div>
                              <p className="text-xs text-muted-foreground">{t('services.fields.metaTitle')}</p>
                              <p className="text-sm text-foreground">{service.meta_title}</p>
                            </div>
                          )}
                          {service.meta_description && (
                            <div>
                              <p className="text-xs text-muted-foreground">{t('services.fields.metaDescription')}</p>
                              <p className="text-sm text-foreground">{service.meta_description}</p>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </Card>
              ) : (
              <Card className="p-6">
                <Form {...form}>
                  <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-4">
                    <div className="grid gap-4 sm:grid-cols-2">
                      <FormField
                        control={form.control}
                        name="name"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>{t('services.fields.name')}</FormLabel>
                            <FormControl>
                              <Input {...field} disabled={!editAllowed} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name="slug"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Slug</FormLabel>
                            <FormControl>
                              <Input {...field} disabled={!editAllowed} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>
                    <div className="flex flex-col gap-4 sm:flex-row">
                      <FormField
                        control={form.control}
                        name="price_type"
                        render={({ field }) => (
                          <FormItem className="w-full sm:w-auto">
                            <FormLabel>{t('services.fields.priceType', { defaultValue: 'Price type' })}</FormLabel>
                            <Select value={field.value} onValueChange={field.onChange} disabled={!editAllowed}>
                              <FormControl>
                                <SelectTrigger>
                                  <SelectValue placeholder={t('services.priceTypes.none', { defaultValue: 'Not specified' })}>
                                    {(value) => {
                                      const labels: Record<string, string> = {
                                        '__none__': t('services.priceTypes.none', { defaultValue: 'Not specified' }),
                                        'fixed': t('services.priceTypes.fixed', { defaultValue: 'Fixed' }),
                                        'from': t('services.priceTypes.from', { defaultValue: 'From' }),
                                        'free': t('services.priceTypes.free', { defaultValue: 'Free' }),
                                        'range': t('services.priceTypes.range', { defaultValue: 'Range' }),
                                      }
                                      return labels[value as string] ?? value
                                    }}
                                  </SelectValue>
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                <SelectItem value="__none__">{t('services.priceTypes.none', { defaultValue: 'Not specified' })}</SelectItem>
                                <SelectItem value="fixed">{t('services.priceTypes.fixed', { defaultValue: 'Fixed' })}</SelectItem>
                                <SelectItem value="from">{t('services.priceTypes.from', { defaultValue: 'From' })}</SelectItem>
                                <SelectItem value="free">{t('services.priceTypes.free', { defaultValue: 'Free' })}</SelectItem>
                                <SelectItem value="range">{t('services.priceTypes.range', { defaultValue: 'Range' })}</SelectItem>
                              </SelectContent>
                            </Select>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      {form.watch('price_type') && form.watch('price_type') !== '__none__' && form.watch('price_type') !== 'free' && (
                        <FormField
                          control={form.control}
                          name="price"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>
                                {form.watch('price_type') === 'range'
                                  ? t('services.fields.priceMin', { defaultValue: 'Min price' })
                                  : t('services.fields.price')}
                              </FormLabel>
                              <FormControl>
                                <Input {...field} type="number" step="0.01" placeholder="0.00" disabled={!editAllowed} />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                      )}
                      {form.watch('price_type') === 'range' && (
                        <FormField
                          control={form.control}
                          name="price_max"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>{t('services.fields.priceMax', { defaultValue: 'Max price' })}</FormLabel>
                              <FormControl>
                                <Input {...field} type="number" step="0.01" placeholder="0.00" disabled={!editAllowed} />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                      )}
                    </div>
                    <FormField
                      control={form.control}
                      name="subtitle"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{t('services.fields.subtitle', { defaultValue: 'Subtitle' })}</FormLabel>
                          <FormControl>
                            <Input {...field} disabled={!editAllowed} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="short_description"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{t('services.fields.shortDescription', { defaultValue: 'Short description' })}</FormLabel>
                          <FormControl>
                            <Input {...field} maxLength={300} disabled={!editAllowed} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="description"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{t('services.fields.description')}</FormLabel>
                          <FormControl>
                            <Textarea {...field} rows={3} disabled={!editAllowed} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <div className="grid gap-4 sm:grid-cols-2">
                      <FormField
                        control={form.control}
                        name="category"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>{t('services.fields.category', { defaultValue: 'Category' })}</FormLabel>
                            <Select
                              value={field.value != null ? String(field.value) : ''}
                              onValueChange={(v) => field.onChange(v === '__none__' ? null : Number(v))}
                            >
                              <FormControl>
                                <SelectTrigger>
                                  <SelectValue placeholder={t('services.fields.noCategory', { defaultValue: 'No category' })} />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                <SelectItem value="__none__">
                                  {t('services.fields.noCategory', { defaultValue: 'No category' })}
                                </SelectItem>
                                {categories.map((cat) => (
                                  <SelectItem key={cat.id} value={String(cat.id)}>
                                    {cat.name}
                                  </SelectItem>
                                ))}
                                <button
                                  type="button"
                                  className="flex w-full items-center gap-2 whitespace-nowrap px-2 py-1.5 text-sm text-indigo-600 hover:bg-indigo-50"
                                  onClick={(e) => {
                                    e.preventDefault()
                                    setNewCategoryOpen(true)
                                  }}
                                >
                                  <Plus className="h-3.5 w-3.5" />
                                  {t('services.fields.newCategory', { defaultValue: 'New category' })}
                                </button>
                              </SelectContent>
                            </Select>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <div /> {/* spacer */}
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <FormField
                        control={form.control}
                        name="meta_title"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>{t('services.fields.metaTitle')}</FormLabel>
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
                            <FormLabel>{t('services.fields.metaDescription')}</FormLabel>
                            <FormControl>
                              <Input {...field} disabled={!editAllowed} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>
                    <details className="group">
                      <summary className="cursor-pointer text-sm font-medium text-muted-foreground hover:text-foreground">
                        {t('services.fields.advancedSettings')}
                      </summary>
                      <div className="mt-4 flex flex-col gap-4">
                        <div className="grid gap-4 sm:grid-cols-3">
                          <FormField
                            control={form.control}
                            name="duration_minutes"
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel>{t('services.fields.duration')}</FormLabel>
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
                                <FormLabel>{t('services.fields.buffer')}</FormLabel>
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
                                <FormLabel>{t('services.fields.capacity')}</FormLabel>
                                <FormControl>
                                  <Input {...field} type="number" disabled={!editAllowed} />
                                </FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                        </div>
                      </div>
                    </details>
                    {editAllowed && (
                      <div className="flex justify-end pt-2">
                        <Button type="submit" disabled={saving}>
                          {saving
                            ? t('services.editor.saving')
                            : isNew
                              ? t('services.editor.create')
                              : t('services.editor.save')}
                        </Button>
                      </div>
                    )}
                  </form>
                </Form>
              </Card>
              )}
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

      <ServiceBlockEditorSheet
        open={!!editingBlock}
        block={editingBlock?.block ?? null}
        blockType={editingBlock?.type ?? null}
        saving={blockSaving}
        onClose={() => setEditingBlock(null)}
        onSave={handleBlockSave}
      />

      <Dialog open={newCategoryOpen} onOpenChange={setNewCategoryOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{t('services.fields.newCategory', { defaultValue: 'New category' })}</DialogTitle>
          </DialogHeader>
          <Input
            placeholder={t('services.fields.categoryName', { defaultValue: 'Category name' })}
            value={newCategoryName}
            onChange={(e) => setNewCategoryName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleCreateCategory()}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setNewCategoryOpen(false)} disabled={categoryCreating}>
              {t('blocks.cancel', { defaultValue: 'Cancel' })}
            </Button>
            <Button onClick={handleCreateCategory} disabled={categoryCreating || !newCategoryName.trim()}>
              {t('services.editor.create')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!pendingSubmit} onOpenChange={() => setPendingSubmit(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('services.slugWarning.title', { defaultValue: 'Change URL slug?' })}</DialogTitle>
            <DialogDescription>
              {t('services.slugWarning.description', {
                defaultValue: 'Changing the slug will break existing links, shared URLs, and may affect search engine rankings. The old URL will stop working immediately.',
              })}
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-lg bg-muted p-3 text-sm">
            <p className="text-muted-foreground">{service?.slug} → <span className="font-medium text-foreground">{pendingSubmit?.slug}</span></p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPendingSubmit(null)}>
              {t('services.slugWarning.cancel', { defaultValue: 'Cancel' })}
            </Button>
            <Button variant="destructive" onClick={() => pendingSubmit && doSave(pendingSubmit)}>
              {t('services.slugWarning.confirm', { defaultValue: 'Change slug' })}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
