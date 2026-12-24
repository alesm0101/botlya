import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Layers, Loader2, Plus } from 'lucide-react'
import { isPlatformStaff, isTenantOwner } from '@/shared/lib/permissions'
import { useAuthStore } from '@/shared/stores/auth'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/shared/ui/tooltip'
import { useUrlModal } from '@/shared/hooks/useUrlModal'
import {
  useActiveTenantId,
  useWorkspaceStore,
  type SwitchResult,
  type Workspace,
} from '@/shared/stores/workspace'
import { cn } from '@/shared/lib/utils'

const COLOR_PALETTE = [
  'bg-indigo-500',
  'bg-emerald-500',
  'bg-amber-500',
  'bg-rose-500',
  'bg-cyan-500',
  'bg-fuchsia-500',
  'bg-slate-500',
]

function hashStringToIndex(s: string, len: number): number {
  let h = 0
  for (let i = 0; i < s.length; i++) {
    h = ((h << 5) - h) + s.charCodeAt(i)
    h |= 0
  }
  return Math.abs(h) % len
}

function colorFor(workspace: Workspace): string {
  return COLOR_PALETTE[hashStringToIndex(workspace.id, COLOR_PALETTE.length)]
}

function initialFor(workspace: Workspace): string {
  return (workspace.name[0] ?? '?').toUpperCase()
}

function RailButton({
  label,
  active,
  onClick,
  className,
  children,
}: {
  label: string
  active?: boolean
  onClick?: () => void
  className?: string
  children: React.ReactNode
}) {
  return (
    <div className="cmp-rail-button relative flex items-center">
      <Tooltip>
        <TooltipTrigger
          render={
            <button
              onClick={onClick}
              className={cn(
                'flex h-10 w-10 items-center justify-center rounded-xl transition-all',
                className,
                active && 'ring-2 ring-white/80',
              )}
            >
              {children}
            </button>
          }
        />
        <TooltipContent side="right" sideOffset={12}>
          {label}
        </TooltipContent>
      </Tooltip>
    </div>
  )
}

export function WorkspaceRail() {
  const { t } = useTranslation()
  const workspaces = useWorkspaceStore((s) => s.workspaces)
  const activeId = useWorkspaceStore((s) => s.activeId)
  const fetched = useWorkspaceStore((s) => s.fetched)
  const activeTenantId = useActiveTenantId()
  const switchWorkspace = useWorkspaceStore((s) => s.switchWorkspace)
  const setPendingSetup = useWorkspaceStore((s) => s.setPendingSetup)
  const createModal = useUrlModal('create-workspace')
  const user = useAuthStore((s) => s.user)
  const canCreateWorkspace = isTenantOwner(user)

  // The store holds every workspace the user has access to across all
  // tenants. The rail represents the *active tenant* only — the
  // cross-tenant view lives in the header's DesktopTenantSwitcher.
  // During the initial bootstrap (`activeTenantId == null`) we render
  // an empty rail rather than the full cross-tenant list — otherwise
  // a multi-tenant user briefly sees ALL workspaces before the active
  // tenant resolves (visual flicker on every reload).
  const tenantWorkspaces = useMemo(
    () =>
      activeTenantId == null
        ? []
        : workspaces.filter((ws) => ws.tenant === activeTenantId),
    [workspaces, activeTenantId],
  )

  // Show a spinner during the brief bootstrap window where the active
  // tenant hasn't resolved yet — otherwise non-owner members see a
  // totally blank rail (no `+` button to fill the void) and the SPA
  // looks frozen. Once the fetch has settled, an unresolved tenant means
  // the user has no reachable workspace: show an empty state instead of
  // spinning forever.
  const isBootstrapping = activeTenantId == null && !fetched
  const isEmpty = fetched && tenantWorkspaces.length === 0
  // Staff with no tenant picked yet (StaffPickTenant fills the page).
  const emptyLabel = isPlatformStaff(user) && activeTenantId == null ? t('tenant.pick') : t('nav.noWorkspaces')

  return (
    <div className="cmp-workspace-rail flex w-14 flex-col items-center justify-between rounded-2xl bg-slate-800 py-4">
      <div className="flex flex-col items-center gap-3">
        {isBootstrapping && (
          // `role="status"` makes the spinner part of an ARIA live
          // region so screen readers announce the loading state.
          // The `<span class="sr-only">` provides the announced text
          // (the Lucide icon is `aria-hidden` and contributes no
          // accessible name). We deliberately do NOT also set
          // `aria-label` on the wrapper — Radix would then announce
          // the text twice ("Loading Loading").
          <span role="status">
            <Loader2
              aria-hidden="true"
              className="h-5 w-5 animate-spin text-white/40"
            />
            <span className="sr-only">{t('common.loading', { defaultValue: 'Loading' })}</span>
          </span>
        )}
        {isEmpty && (
          <Tooltip>
            <TooltipTrigger
              render={
                <span
                  role="status"
                  // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- focusable so keyboard users can open the tooltip
                  tabIndex={0}
                  className="flex h-10 w-10 items-center justify-center rounded-xl border-2 border-dashed border-white/20"
                >
                  <Layers aria-hidden="true" className="h-[18px] w-[18px] text-white/40" />
                  <span className="sr-only">{emptyLabel}</span>
                </span>
              }
            />
            <TooltipContent side="right" sideOffset={12}>
              {emptyLabel}
            </TooltipContent>
          </Tooltip>
        )}
        {tenantWorkspaces.map((ws) => {
          const isActive = ws.id === activeId
          const handleSwitch = async () => {
            try {
              const result: SwitchResult = await switchWorkspace(ws.id)
              // Hand off the forced-enrollment challenge to the Header's
              // shared `Setup2FAModal` via the workspace store so we
              // don't fork a second modal here. Without this branch
              // the rail would falsely toast "Switched" on a 202.
              if (result.kind === 'requires_2fa_setup') {
                setPendingSetup({
                  setupToken: result.setup_token,
                  targetWorkspaceId: ws.id,
                  targetName: ws.name,
                })
                return
              }
              toast.success(t('workspace.toasts.switched', { name: ws.name }))
            } catch (err: unknown) {
              const apiError = err as { detail?: string }
              toast.error(apiError.detail ?? t('workspace.toasts.switchError'))
            }
          }
          return (
            <div key={ws.id} className="group">
              <RailButton
                label={ws.name}
                active={isActive}
                onClick={() => !isActive && handleSwitch()}
                className={cn(
                  'text-sm font-bold text-white',
                  colorFor(ws),
                  !isActive && 'opacity-70 hover:opacity-100',
                )}
              >
                {initialFor(ws)}
              </RailButton>
            </div>
          )
        })}
        {canCreateWorkspace && (
          <RailButton
            label={t('nav.addWorkspace')}
            onClick={() => createModal.openModal()}
            className="border-2 border-dashed border-white/30 hover:border-white/50"
          >
            <Plus className="h-[18px] w-[18px] text-white/50" />
          </RailButton>
        )}
      </div>
      <div className="flex flex-col items-center">
        {/* App logo (Botlya), not a tenant or workspace: say so on hover. */}
        <Tooltip>
          <TooltipTrigger
            render={
              <span
                role="img"
                aria-label={t('common.appName')}
                className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500"
              >
                <span aria-hidden="true" className="text-sm font-bold text-white">B</span>
              </span>
            }
          />
          <TooltipContent side="right" sideOffset={12}>
            {t('common.appName')}
          </TooltipContent>
        </Tooltip>
      </div>
    </div>
  )
}
