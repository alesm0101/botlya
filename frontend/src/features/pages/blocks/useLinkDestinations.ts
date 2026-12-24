import { useEffect, useMemo, useState } from 'react'
import { useAuthStore } from '@/shared/stores/auth'
import { listPages, type Page } from '../api'
import { listServices, type Service } from '@/shared/api/services'
import { useActiveWorkspace } from '@/shared/stores/workspace'
import type { LinkDestination } from './LinkPicker'

function pageTitle(p: Page, defaultLocale: string): string {
  return (
    p.translations.find((t) => t.locale === defaultLocale)?.title ??
    p.translations[0]?.title ??
    ''
  )
}
function pageSlug(p: Page, defaultLocale: string): string {
  return (
    p.translations.find((t) => t.locale === defaultLocale)?.slug ??
    p.translations[0]?.slug ??
    ''
  )
}
function serviceName(s: Service, defaultLocale: string): string {
  return (
    s.translations.find((t) => t.locale === defaultLocale)?.name ??
    s.translations[0]?.name ??
    ''
  )
}
function serviceSlug(s: Service, defaultLocale: string): string {
  return (
    s.translations.find((t) => t.locale === defaultLocale)?.slug ??
    s.translations[0]?.slug ??
    ''
  )
}

export function useLinkDestinations(): LinkDestination[] {
  const user = useAuthStore((s) => s.user)
  const workspace = useActiveWorkspace()
  const tenantSlug = user?.tenant_slug ?? ''
  const workspaceSlug = user?.active_workspace_slug ?? ''
  const defaultLocale = workspace?.default_locale ?? 'es'

  const [pages, setPages] = useState<Page[]>([])
  const [services, setServices] = useState<Service[]>([])

  useEffect(() => {
    listPages().then(setPages).catch(() => {})
    listServices().then(setServices).catch(() => {})
  }, [])

  // Memoise so each render doesn't produce a fresh array of objects with
  // fresh lambdas — that defeats `memo()` on any consumer (e.g.
  // `GalleryImageRow`) that takes the result as a prop.
  return useMemo<LinkDestination[]>(() => [
    {
      type: 'page',
      label: 'Page',
      items: pages.map((p) => ({
        id: p.id,
        title: pageTitle(p, defaultLocale) || '(untitled)',
        slug: pageSlug(p, defaultLocale),
      })),
      buildUrl: (item) => `/pages/${item.id}`,
      detectUrl: (url) => {
        const match = url.match(/^\/pages\/([0-9a-f-]+)/)
        return match ? match[1] : null
      },
    },
    {
      type: 'service',
      label: 'Service',
      items: services.map((s) => ({
        id: s.id,
        title: serviceName(s, defaultLocale) || '(untitled)',
        slug: serviceSlug(s, defaultLocale),
      })),
      buildUrl: (item) =>
        `/p/${tenantSlug}/${workspaceSlug}/services/${item.slug}`,
      detectUrl: (url) => {
        const match = url.match(/^\/p\/[^/]+\/[^/]+\/services\/([^/]+)/)
        if (!match) return null
        const svc = services.find((s) => serviceSlug(s, defaultLocale) === match[1])
        return svc ? svc.id : null
      },
    },
  ], [pages, services, defaultLocale, tenantSlug, workspaceSlug])
}
