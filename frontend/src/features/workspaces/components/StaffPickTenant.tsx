import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Building2, Loader2 } from 'lucide-react'
import { Button } from '@/shared/ui/button'
import { Card } from '@/shared/ui/card'
import { useSwitchTenant } from '../hooks/useSwitchTenant'
import { useWorkspaceStore } from '@/shared/stores/workspace'

/**
 * Start state for platform staff with no active workspace: they see every
 * tenant's workspaces, so instead of an arbitrary default they pick the
 * tenant to work in. Picking activates its first workspace server-side
 * (`switchTenant`), so the backend scopes lists and creates to it.
 */
export function StaffPickTenant() {
  const { t } = useTranslation()
  const workspaces = useWorkspaceStore((s) => s.workspaces)
  const loadError = useWorkspaceStore((s) => s.error)
  const loading = useWorkspaceStore((s) => s.loading)
  const fetchWorkspaces = useWorkspaceStore((s) => s.fetchWorkspaces)
  const setPendingSetup = useWorkspaceStore((s) => s.setPendingSetup)
  const switchToTenant = useSwitchTenant(setPendingSetup)
  const [switching, setSwitching] = useState<string | null>(null)

  const tenants = useMemo(() => {
    const byId = new Map<string, { id: string; name: string; workspaceCount: number }>()
    for (const ws of workspaces) {
      const entry = byId.get(ws.tenant)
      if (entry) entry.workspaceCount += 1
      else byId.set(ws.tenant, { id: ws.tenant, name: ws.tenant_name, workspaceCount: 1 })
    }
    return Array.from(byId.values()).sort((a, b) => a.name.localeCompare(b.name))
  }, [workspaces])

  const handlePick = async (tenant: { id: string; name: string }) => {
    setSwitching(tenant.id)
    try {
      await switchToTenant(tenant)
    } finally {
      setSwitching(null)
    }
  }

  return (
    <div className="cmp-staff-pick-tenant flex flex-1 items-start justify-center p-6 lg:p-8">
      <Card className="w-full max-w-lg gap-4 p-6">
        <div>
          <h1 className="text-lg font-semibold text-foreground">{t('staffPickTenant.title')}</h1>
          <p className="text-sm text-muted-foreground">{t('staffPickTenant.body')}</p>
        </div>
        {loading && tenants.length === 0 ? (
          <div role="status" className="flex justify-center py-4">
            <Loader2 aria-hidden="true" className="h-5 w-5 animate-spin text-muted-foreground" />
            <span className="sr-only">{t('common.loading')}</span>
          </div>
        ) : loadError && tenants.length === 0 ? (
          <div role="alert" className="flex flex-col items-start gap-2">
            <p className="text-sm text-destructive">{t('staffPickTenant.loadError')}</p>
            <Button variant="outline" size="sm" onClick={() => void fetchWorkspaces()}>
              {t('common.retry')}
            </Button>
          </div>
        ) : tenants.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('staffPickTenant.empty')}</p>
        ) : (
          <ul className="flex max-h-[60vh] flex-col gap-2 overflow-y-auto">
            {tenants.map((tenant) => (
              <li key={tenant.id}>
                <button
                  type="button"
                  onClick={() => void handlePick(tenant)}
                  disabled={switching !== null}
                  className="flex w-full items-center gap-3 rounded-lg border border-border p-3 text-left transition-colors hover:bg-accent disabled:opacity-60"
                >
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-secondary text-secondary-foreground">
                    {switching === tenant.id
                      ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                      : <Building2 aria-hidden="true" className="h-4 w-4" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-foreground">{tenant.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {t('staffPickTenant.workspaceCount', { count: tenant.workspaceCount })}
                    </p>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}
