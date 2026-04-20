import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useSearchParams } from 'react-router'
import { Clock, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { MobileBreadcrumbBar } from '@/components/layout/Breadcrumb'
import { PriceDisplay } from '@/components/PriceDisplay'
import { cn } from '@/lib/utils'
import { canEdit } from '@/lib/permissions'
import { useAuthStore } from '@/stores/auth'
import { useActiveWorkspace, useWorkspaceStore } from '@/stores/workspace'
import { deleteService, listServices, type Service } from '@/lib/services'

const LOCALE_LABELS: Record<string, string> = {
  es: 'ES', en: 'EN', pt: 'PT', fr: 'FR', de: 'DE', it: 'IT',
}

const STATUS_VARIANT: Record<string, 'default' | 'secondary' | 'outline'> = {
  active: 'default',
  draft: 'secondary',
  archived: 'outline',
}

export function ServicesListPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const user = useAuthStore((s) => s.user)
  const editAllowed = canEdit(user)
  const activeWorkspaceId = useWorkspaceStore((s) => s.activeId)
  const workspace = useActiveWorkspace()
  const supportedLocales = (workspace?.supported_locales ?? []).filter(Boolean) as string[]
  const defaultLocale = workspace?.default_locale ?? 'es'
  const urlLocale = searchParams.get('locale')
  const locale = urlLocale && supportedLocales.includes(urlLocale) ? urlLocale : defaultLocale

  const setLocale = (next: string) => {
    setSearchParams((prev) => {
      const params = new URLSearchParams(prev)
      if (next === defaultLocale) params.delete('locale')
      else params.set('locale', next)
      return params
    }, { replace: true })
  }

  const [services, setServices] = useState<Service[]>([])
  const [loading, setLoading] = useState(true)
  const [pendingDelete, setPendingDelete] = useState<Service | null>(null)
  const [deleting, setDeleting] = useState(false)
  const localeLabel = LOCALE_LABELS[locale] ?? locale.toUpperCase()

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    listServices(locale)
      .then((data) => {
        if (!cancelled) setServices(data)
      })
      .catch(() => {
        if (!cancelled) toast.error(t('services.errors.load', { defaultValue: 'Could not load services' }))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => { cancelled = true }
  }, [activeWorkspaceId, locale, t])

  const handleDelete = async () => {
    if (!pendingDelete) return
    setDeleting(true)
    try {
      await deleteService(pendingDelete.id)
      setServices((prev) => prev.filter((s) => s.id !== pendingDelete.id))
      toast.success(t('services.toasts.deleted', { defaultValue: 'Service deleted' }))
    } catch {
      toast.error(t('services.errors.delete', { defaultValue: 'Could not delete service' }))
    } finally {
      setPendingDelete(null)
      setDeleting(false)
    }
  }

  return (
    <div>
      <MobileBreadcrumbBar />
      <div className="flex flex-col gap-6 p-6 lg:p-8">
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <h1 className="text-2xl font-semibold text-foreground">
              {t('services.title', { defaultValue: 'Services' })}
            </h1>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            {supportedLocales.length > 1 && (
              <div
                role="tablist"
                aria-label={t('services.localeTabs', { defaultValue: 'Filter by language' })}
                className="flex gap-1 rounded-lg bg-muted p-1 w-fit"
              >
                {supportedLocales.map((l) => {
                  const isActive = l === locale
                  return (
                    <button
                      key={l}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setLocale(l)}
                      className={cn(
                        'rounded-md px-4 py-1.5 text-xs font-semibold uppercase transition-colors',
                        isActive
                          ? 'bg-card text-foreground shadow-sm'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {LOCALE_LABELS[l] ?? l.toUpperCase()}
                    </button>
                  )
                })}
              </div>
            )}
            {editAllowed && (
              <Button
                onClick={() => navigate(`/services/new?locale=${locale}`)}
                className="w-full sm:w-auto"
              >
                <Plus className="h-4 w-4" />
                {supportedLocales.length > 1
                  ? t('services.newServiceInLocale', {
                      locale: localeLabel,
                      defaultValue: 'New service ({{locale}})',
                    })
                  : t('services.newService', { defaultValue: 'New service' })}
              </Button>
            )}
          </div>
        </div>

        {loading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-40 rounded-2xl" />
            ))}
          </div>
        ) : services.length === 0 ? (
          <Card className="flex flex-col items-center gap-3 p-12 text-center">
            <p className="text-sm text-muted-foreground">
              {t('services.empty', { defaultValue: 'No services yet. Create your first one.' })}
            </p>
            {editAllowed && (
              <Button onClick={() => navigate(`/services/new?locale=${locale}`)}>
                <Plus className="h-4 w-4" />
                {supportedLocales.length > 1
                  ? t('services.newServiceInLocale', {
                      locale: localeLabel,
                      defaultValue: 'New service ({{locale}})',
                    })
                  : t('services.newService', { defaultValue: 'New service' })}
              </Button>
            )}
          </Card>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {services.map((service) => (
              <Card
                key={service.id}
                className="group relative cursor-pointer gap-2 p-5 pr-10 transition-shadow hover:shadow-md"
                onClick={() => navigate(`/services/${service.id}`)}
              >
                <div className="flex items-start justify-between">
                  <div className="flex-1">
                    <h3 className="font-medium text-foreground">{service.name}</h3>
                    <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                      {service.duration_minutes ? (
                        <>
                          <Clock className="h-3.5 w-3.5" />
                          {service.duration_minutes} min
                        </>
                      ) : (
                        <span>{new Date(service.created_at).toLocaleDateString()}</span>
                      )}
                      <PriceDisplay
                        price={service.price}
                        priceMax={service.price_max}
                        priceType={service.price_type}
                        className="ml-1 font-medium text-foreground"
                      />
                    </div>
                  </div>
                  <Badge variant={STATUS_VARIANT[service.status] ?? 'secondary'}>
                    {t(`services.status.${service.status}`, { defaultValue: service.status })}
                  </Badge>
                </div>
                {service.short_description || service.description && (
                  <p className="line-clamp-2 text-sm text-muted-foreground">
                    {service.short_description || service.description}
                  </p>
                )}
                {editAllowed && (
                  <div
                    className="absolute right-2 top-2 opacity-0 transition-opacity group-hover:opacity-100"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <DropdownMenu>
                      <DropdownMenuTrigger className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground">
                        <MoreHorizontal className="h-4 w-4" />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => navigate(`/services/${service.id}`)}>
                          <Pencil className="mr-2 h-4 w-4" />
                          {t('services.edit', { defaultValue: 'Edit' })}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          className="text-rose-600"
                          onClick={() => setPendingDelete(service)}
                        >
                          <Trash2 className="mr-2 h-4 w-4" />
                          {t('services.delete', { defaultValue: 'Delete' })}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                )}
              </Card>
            ))}
          </div>
        )}
      </div>

      <Dialog open={!!pendingDelete} onOpenChange={() => setPendingDelete(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {t('services.confirmDelete.title', { defaultValue: 'Delete service' })}
            </DialogTitle>
            <DialogDescription>
              {t('services.confirmDelete.description', {
                defaultValue: 'This service and all its blocks will be permanently removed.',
                title: pendingDelete?.name,
              })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPendingDelete(null)} disabled={deleting}>
              {t('services.confirmDelete.cancel', { defaultValue: 'Cancel' })}
            </Button>
            <Button variant="destructive" onClick={handleDelete} disabled={deleting}>
              {t('services.confirmDelete.confirm', { defaultValue: 'Delete' })}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
