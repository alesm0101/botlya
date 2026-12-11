import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Building2, Loader2 } from 'lucide-react'
import { Card } from '@/components/ui/card'
import { localizedErrorOr } from '@/lib/api'
import { useWorkspaceStore, WorkspaceSwitchError } from '@/stores/workspace'

/**
 * Start state for platform staff with no active workspace: they see every
 * tenant's workspaces, so instead of an arbitrary default they pick the
 * tenant to work in. Picking activates its first workspace server-side
 * (`switchTenant`), so the backend scopes lists and creates to it.
 */
export function StaffPickTenant() {
  const { t } = useTranslation()
  const workspaces = useWorkspaceStore((s) => s.workspaces)
  const switchTenant = useWorkspaceStore((s) => s.switchTenant)
  const setPendingSetup = useWorkspaceStore((s) => s.setPendingSetup)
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
      const result = await switchTenant(tenant.id)
      if (result.kind === 'requires_2fa_setup') {
        const target = workspaces.find((ws) => ws.tenant === tenant.id)
        setPendingSetup({ setupToken: result.setup_token, targetWorkspaceId: target?.id ?? '', targetName: tenant.name })
        return
      }
      toast.success(t('tenant.toasts.switched', { name: tenant.name }))
    } catch (err: unknown) {
      if (err instanceof WorkspaceSwitchError) {
        toast.error(t('tenant.toasts.noWorkspace'))
        return
      }
      toast.error(localizedErrorOr(err, t('tenant.toasts.switchError')))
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
        {tenants.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('staffPickTenant.empty')}</p>
        ) : (
          <ul className="flex flex-col gap-2">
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
