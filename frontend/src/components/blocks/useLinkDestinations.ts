import { useEffect, useState } from 'react'
import { useAuthStore } from '@/stores/auth'
import { listPages, type Page } from '@/lib/pages'
import { listServices, type Service } from '@/lib/services'
import type { LinkDestination } from './LinkPicker'

export function useLinkDestinations(): LinkDestination[] {
  const user = useAuthStore((s) => s.user)
  const tenantSlug = user?.tenant_slug ?? ''
  const workspaceSlug = user?.workspace_slug ?? ''

  const [pages, setPages] = useState<Page[]>([])
  const [services, setServices] = useState<Service[]>([])

  useEffect(() => {
    listPages().then(setPages).catch(() => {})
    listServices().then(setServices).catch(() => {})
  }, [])

  return [
    {
      type: 'page',
      label: 'Page',
      items: pages.map((p) => ({ id: p.id, title: p.title, slug: p.slug })),
      buildUrl: (item) => `/pages/${item.id}`,
      detectUrl: (url) => {
        const match = url.match(/^\/pages\/(\d+)/)
        return match ? match[1] : null
      },
    },
    {
      type: 'service',
      label: 'Service',
      items: services.map((s) => ({ id: s.id, title: s.name, slug: s.slug })),
      buildUrl: (item) => `/p/${tenantSlug}/${workspaceSlug}/services/${item.slug}`,
      detectUrl: (url) => {
        const match = url.match(/^\/p\/[^/]+\/[^/]+\/services\/([^/]+)/)
        if (!match) return null
        const svc = services.find((s) => s.slug === match[1])
        return svc ? String(svc.id) : null
      },
    },
  ]
}
