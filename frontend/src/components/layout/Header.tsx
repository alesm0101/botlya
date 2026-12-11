import { useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { Bell, Building2, Check, ChevronsUpDown, LogOut, Plus, User as UserIcon } from 'lucide-react'
import { useUrlModal } from '@/hooks/useUrlModal'
import { isPlatformStaff, isTenantOwner } from '@/lib/permissions'
import { Setup2FAModal } from '@/components/profile/Setup2FAModal'
import { useAuthStore } from '@/stores/auth'
import type { AuthUser } from '@/lib/auth'
import {
  useActiveTenantId,
  useActiveWorkspace,
  useWorkspaceStore,
  WorkspaceSwitchError,
  type PendingSetup,
  type SwitchResult,
  type Workspace,
} from '@/stores/workspace'
import { Breadcrumb } from './Breadcrumb'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { cn } from '@/lib/utils'
import { shouldShowEmail, userDisplayName, userInitials } from '@/lib/user'

type TenantEntry = AuthUser['tenants'][number]

/** Callback that the individual switchers use to hand off the 2FA
 *  enrollment challenge. The shared `<Setup2FAModal>` lives in
 *  `<Header>` (mounted once); the rail and the dialogs funnel into
 *  the same `setPendingSetup` Zustand setter so only one modal ever
 *  renders. */
type On2FASetupRequired = (args: PendingSetup) => void

const WORKSPACE_COLORS = [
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

function workspaceColor(workspace: Workspace): string {
  return WORKSPACE_COLORS[hashStringToIndex(workspace.id, WORKSPACE_COLORS.length)]
}

function workspaceInitial(workspace: Workspace): string {
  return (workspace.name[0] ?? '?').toUpperCase()
}

/** Group workspaces by tenant id, preserving the order in which tenants
 *  first appear in the input list. Returns `[tenantId, workspaces[]]`
 *  tuples — using an array (not a Map.entries) so React's render order
 *  is stable and the keys are tenant ids. */
function groupWorkspacesByTenant(
  workspaces: Workspace[],
): Array<{ tenantId: string; tenantName: string; workspaces: Workspace[] }> {
  const groups = new Map<string, { tenantId: string; tenantName: string; workspaces: Workspace[] }>()
  for (const ws of workspaces) {
    const existing = groups.get(ws.tenant)
    if (existing) {
      existing.workspaces.push(ws)
    } else {
      groups.set(ws.tenant, {
        tenantId: ws.tenant,
        tenantName: ws.tenant_name,
        workspaces: [ws],
      })
    }
  }
  return Array.from(groups.values())
}

function MobileWorkspaceSwitcher({ onRequires2FASetup }: { onRequires2FASetup: On2FASetupRequired }) {
  const { t } = useTranslation()
  const workspaces = useWorkspaceStore((s) => s.workspaces)
  const switchWorkspace = useWorkspaceStore((s) => s.switchWorkspace)
  const active = useActiveWorkspace()
  const createModal = useUrlModal('create-workspace')
  const user = useAuthStore((s) => s.user)
  const [open, setOpen] = useState(false)

  const grouped = useMemo(() => groupWorkspacesByTenant(workspaces), [workspaces])
  const multiTenant = grouped.length > 1
  // The mobile switcher spans workspaces from every tenant the user
  // belongs to. The "+ Add workspace" button should follow the same
  // span: visible when the user is owner of ANY tenant (or staff),
  // not just the active one — otherwise switching tabs in the list
  // flickers the button on/off based on the active tenant.
  // `isTenantOwner` already covers `is_staff`, so the staff branch is
  // implicit and not repeated here.
  const canCreateWorkspace = (user?.tenants ?? []).some((tenant) => tenant.is_owner) || isTenantOwner(user)

  const handleSwitch = async (ws: { id: string; name: string }) => {
    setOpen(false)
    try {
      const result: SwitchResult = await switchWorkspace(ws.id)
      if (result.kind === 'requires_2fa_setup') {
        onRequires2FASetup({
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

  if (!active) {
    return (
      <button
        className="cmp-mobile-workspace-switcher flex items-center gap-2 rounded-lg bg-muted px-3 py-1.5 text-sm text-muted-foreground border border-border lg:hidden"
        disabled
      >
        <span>—</span>
      </button>
    )
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <button className="flex items-center gap-2 rounded-lg bg-muted px-3 py-1.5 text-sm border border-border transition-colors hover:bg-accent lg:hidden">
            <div className={cn('flex h-5.5 w-5.5 items-center justify-center rounded', workspaceColor(active))}>
              <span className="text-[10px] font-bold text-white">{workspaceInitial(active)}</span>
            </div>
            <span className="font-medium text-foreground">
              {/* Staff see every tenant: say which one this workspace is in. */}
              {isPlatformStaff(user) ? `${active.tenant_name} / ${active.name}` : active.name}
            </span>
            <ChevronsUpDown className="h-3.5 w-3.5 text-muted-foreground" />
          </button>
        }
      />
      <PopoverContent align="end" sideOffset={8} className="cmp-mobile-workspace-switcher w-72 p-2">
        <p className="px-2 py-1 text-xs font-medium text-muted-foreground">
          {t('header.switchWorkspace')}
        </p>
        <div className="flex flex-col">
          {grouped.map((group, idx) => (
            <div key={group.tenantId} className={cn(idx > 0 && 'mt-2 border-t border-border pt-2')}>
              {multiTenant && (
                <p className="flex items-center gap-1.5 px-2 pb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                  <Building2 className="h-3 w-3" />
                  {group.tenantName}
                </p>
              )}
              {group.workspaces.map((ws) => (
                <button
                  key={ws.id}
                  onClick={() => ws.id !== active.id && handleSwitch(ws)}
                  className="flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left hover:bg-background"
                >
                  <div
                    className={cn(
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-md',
                      workspaceColor(ws),
                    )}
                  >
                    <span className="text-xs font-bold text-white">{workspaceInitial(ws)}</span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-foreground">{ws.name}</p>
                    <p className="truncate text-xs text-muted-foreground">{ws.slug}</p>
                  </div>
                  {ws.id === active.id && <Check className="h-4 w-4 shrink-0 text-indigo-500" />}
                </button>
              ))}
            </div>
          ))}
        </div>
        {canCreateWorkspace && (
          <div className="mt-1 border-t border-border pt-1">
            <button
              onClick={() => {
                setOpen(false)
                createModal.openModal()
              }}
              className="flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-sm text-indigo-500 hover:bg-accent"
            >
              <Plus className="h-4 w-4" />
              {t('nav.addWorkspace')}
            </button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}

function NotificationsMenu() {
  const { t } = useTranslation()

  const notifications = [
    {
      id: 1,
      title: t('header.notif.welcomeTitle'),
      message: t('header.notif.welcomeMessage'),
      time: '2m',
      unread: true,
    },
  ]

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            className="relative rounded-md p-1 outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-indigo-200"
            aria-label={t('header.notifications')}
          >
            <Bell className="h-5 w-5 text-muted-foreground" />
            {notifications.some((n) => n.unread) && (
              <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-rose-500 ring-2 ring-background" />
            )}
          </button>
        }
      />
      <DropdownMenuContent align="end" sideOffset={8} className="cmp-notifications-menu w-80 p-0">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <p className="text-sm font-medium text-foreground">
            {t('header.notifications')}
          </p>
          <button className="text-xs text-indigo-500 hover:underline">
            {t('header.markAllRead')}
          </button>
        </div>
        <div className="max-h-80 overflow-y-auto">
          {notifications.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">
              {t('header.noNotifications')}
            </p>
          ) : (
            notifications.map((n) => (
              <div
                key={n.id}
                className="flex items-start gap-3 border-b border-border px-4 py-3 last:border-b-0 hover:bg-background"
              >
                {n.unread && (
                  <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-indigo-500" />
                )}
                <div className="flex-1">
                  <p className="text-sm font-medium text-foreground">{n.title}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{n.message}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{n.time}</p>
                </div>
              </div>
            ))
          )}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function UserMenu() {
  const { t } = useTranslation()
  const { user, logout } = useAuthStore()
  const navigate = useNavigate()

  const handleLogout = async () => {
    try {
      await logout()
      toast.success(t('auth.toasts.loggedOut'))
      navigate('/login', { replace: true })
    } catch (err: unknown) {
      const apiError = err as { detail?: string }
      toast.error(apiError.detail ?? t('auth.toasts.logoutError'))
    }
  }

  const initial = userInitials(user)
  const displayName = userDisplayName(user)

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="rounded-full outline-none transition-shadow hover:ring-2 hover:ring-indigo-200 focus-visible:ring-2 focus-visible:ring-indigo-300"
        aria-label={t('header.userMenu')}
      >
        <Avatar>
          <AvatarFallback className="bg-indigo-500 text-sm font-semibold uppercase text-white">
            {initial}
          </AvatarFallback>
        </Avatar>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={8} className="cmp-user-menu w-56 p-0">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="border-b border-border px-4 py-3">
            <p className="truncate text-sm font-medium text-foreground">{displayName}</p>
            {shouldShowEmail(user) && (
              <p className="truncate text-xs font-normal text-muted-foreground">{user?.email}</p>
            )}
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuGroup className="p-1">
          <DropdownMenuItem onClick={() => navigate('/profile')}>
            <UserIcon className="h-4 w-4" />
            {t('header.profile')}
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup className="p-1">
          <DropdownMenuItem variant="destructive" onClick={handleLogout}>
            <LogOut className="h-4 w-4" />
            {t('header.logout')}
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function DesktopWorkspaceLabel() {
  const active = useActiveWorkspace()
  if (!active) return null

  return (
    <div className="cmp-desktop-workspace-label hidden items-center gap-2 rounded-lg bg-muted px-3 py-1.5 border border-border lg:flex">
      <div className={cn('flex h-5 w-5 items-center justify-center rounded', workspaceColor(active))}>
        <span className="text-[10px] font-bold text-white">{workspaceInitial(active)}</span>
      </div>
      <span className="text-sm font-medium text-foreground">{active.name}</span>
    </div>
  )
}

interface SwitcherTenant {
  id: string
  name: string
  is_owner: boolean
  /** False for platform staff looking at a tenant they don't belong to. */
  isMember: boolean
}

/** Tenants offered by the switcher: the user's memberships, plus — for
 *  platform staff — every tenant of the workspaces they can see (all of
 *  them), so staff can move between tenants without memberships. */
function switcherTenants(memberships: TenantEntry[], workspaces: Workspace[], staff: boolean): SwitcherTenant[] {
  const result: SwitcherTenant[] = memberships.map((tenant) => ({
    id: tenant.id, name: tenant.name, is_owner: tenant.is_owner, isMember: true,
  }))
  if (!staff) return result
  const known = new Set(result.map((tenant) => tenant.id))
  for (const group of groupWorkspacesByTenant(workspaces)) {
    if (known.has(group.tenantId)) continue
    known.add(group.tenantId)
    result.push({ id: group.tenantId, name: group.tenantName, is_owner: false, isMember: false })
  }
  return result
}

/** Desktop-only tenant switcher. Only renders when the user belongs to
 *  more than one tenant — single-tenant users see just the workspace
 *  label (the `WorkspaceRail` on the left already covers their needs).
 *
 *  Picking a tenant activates the first available workspace of that
 *  tenant; the backend treats `active_workspace` as the tenant anchor,
 *  so the user immediately lands inside the target tenant. */
function DesktopTenantSwitcher({ onRequires2FASetup }: { onRequires2FASetup: On2FASetupRequired }) {
  const { t } = useTranslation()
  const user = useAuthStore((s) => s.user)
  const switchTenant = useWorkspaceStore((s) => s.switchTenant)
  const workspaces = useWorkspaceStore((s) => s.workspaces)
  const activeTenantId = useActiveTenantId()
  const [open, setOpen] = useState(false)

  const staff = isPlatformStaff(user)
  const tenants = useMemo(() => switcherTenants(user?.tenants ?? [], workspaces, staff), [user?.tenants, workspaces, staff])
  // Staff see every tenant and may have none picked yet (StaffPickTenant):
  // the switcher shows as soon as there is one. Members only when they
  // belong to more than one.
  if (staff ? tenants.length === 0 : tenants.length <= 1) return null

  const activeTenant = tenants.find((tenant) => tenant.id === activeTenantId) ?? null

  const handleSwitch = async (tenant: SwitcherTenant) => {
    if (tenant.id === activeTenantId) {
      setOpen(false)
      return
    }
    setOpen(false)
    try {
      const result: SwitchResult = await switchTenant(tenant.id)
      if (result.kind === 'requires_2fa_setup') {
        const targetWorkspace = workspaces.find((w) => w.tenant === tenant.id)
        onRequires2FASetup({
          setupToken: result.setup_token,
          targetWorkspaceId: targetWorkspace?.id ?? '',
          targetName: tenant.name,
        })
        return
      }
      toast.success(t('tenant.toasts.switched', { name: tenant.name }))
    } catch (err: unknown) {
      if (err instanceof WorkspaceSwitchError) {
        const message =
          err.code === 'workspaces_loading'
            ? t('tenant.toasts.loading', { defaultValue: 'Workspaces still loading, try again in a moment.' })
            : t('tenant.toasts.noWorkspace', { defaultValue: 'No reachable workspace in this tenant yet.' })
        toast.error(message)
        return
      }
      const apiError = err as { detail?: string }
      toast.error(apiError.detail ?? t('tenant.toasts.switchError'))
    }
  }

  // During the brief bootstrap window the active tenant may not be
  // resolved yet. The switcher's trigger shows a "Loading…" label;
  // disabling the button prevents opening a popover whose tenant
  // entries also haven't fully resolved their owner flags.
  const isBootstrapping = activeTenant == null && !staff
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        disabled={isBootstrapping}
        render={
          <button
            aria-label={t('tenant.switch')}
            disabled={isBootstrapping}
            className="hidden items-center gap-2 rounded-lg bg-muted px-3 py-1.5 text-sm border border-border transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-60 lg:flex"
          >
            <Building2 aria-hidden="true" className="h-4 w-4 text-muted-foreground" />
            <span className="font-medium text-foreground">
              {activeTenant?.name ?? (staff ? t('tenant.pick') : t('tenant.unknown'))}
            </span>
            <ChevronsUpDown aria-hidden="true" className="h-3.5 w-3.5 text-muted-foreground" />
          </button>
        }
      />
      <PopoverContent align="end" sideOffset={8} className="cmp-desktop-tenant-switcher w-64 p-2">
        <p className="px-2 py-1 text-xs font-medium text-muted-foreground">
          {t('tenant.switch')}
        </p>
        <div className="flex flex-col">
          {tenants.map((tenant) => (
            <button
              key={tenant.id}
              onClick={() => handleSwitch(tenant)}
              className="flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left hover:bg-background"
            >
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-secondary text-secondary-foreground">
                <Building2 aria-hidden="true" className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-foreground">{tenant.name}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {(() => {
                    // Owner of the tenant wins — it's the highest authority
                    // and applies regardless of the active workspace.
                    if (tenant.is_owner) return t('tenant.role.owner')
                    // Staff looking at a tenant they don't belong to.
                    if (!tenant.isMember) return t('tenant.role.platformStaff')
                    // For the *active* tenant we know the user's role in
                    // the currently selected workspace (carried on the
                    // /me payload). Surfacing it here gives more useful
                    // information than the generic "Member" label.
                    // For non-active tenants we don't have per-workspace
                    // role data (the workspaces store doesn't carry it),
                    // so fall back to "Member" which is still accurate.
                    if (tenant.id === activeTenantId && user?.role) {
                      const key = `tenant.role.workspace.${user.role}` as const
                      return t(key, { defaultValue: user.role })
                    }
                    return t('tenant.role.member')
                  })()}
                </p>
              </div>
              {tenant.id === activeTenantId && (
                <Check aria-hidden="true" className="h-4 w-4 shrink-0 text-indigo-500" />
              )}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}

/** The 2FA challenge modal subscribes to `pendingSetup` and re-runs
 *  `switchWorkspace` once enrollment completes. Lifted out of `Header`
 *  so the modal's state changes don't re-render the unrelated header
 *  subtree (popovers, notifications, user menu) on every open/close. */
function PendingSetup2FAGate() {
  const { t } = useTranslation()
  const switchWorkspace = useWorkspaceStore((s) => s.switchWorkspace)
  const pendingSetup = useWorkspaceStore((s) => s.pendingSetup)
  const setPendingSetup = useWorkspaceStore((s) => s.setPendingSetup)
  // In-flight token — if a second enrollment finishes while the first
  // is mid-retry, the older retry's resolution must not fire a toast
  // for the wrong target. We bump the token before each retry and
  // bail when the resolved retry doesn't match.
  const inFlightRef = useRef(0)

  const handle2FACompleted = async () => {
    if (pendingSetup == null) return
    const { targetWorkspaceId, targetName } = pendingSetup
    setPendingSetup(null)
    if (!targetWorkspaceId) return
    const myToken = ++inFlightRef.current
    try {
      const result = await switchWorkspace(targetWorkspaceId)
      // Drop the result if a newer retry started in the meantime —
      // its own resolution will show its own toast.
      if (myToken !== inFlightRef.current) return
      if (result.kind === 'ok') {
        toast.success(t('workspace.toasts.switched', { name: targetName }))
        return
      }
      // Defensive: backend still refused the activation even after the
      // user just completed enrollment — could happen on recovery-codes
      // device confirmation latency, clock skew, or a backend-side
      // policy change between the two requests. Surface a clear error
      // instead of letting the user think the click did nothing.
      toast.error(t('workspace.toasts.stillRequires2fa'))
    } catch (err: unknown) {
      if (myToken !== inFlightRef.current) return
      const apiError = err as { detail?: string }
      toast.error(apiError.detail ?? t('workspace.toasts.switchError'))
    }
  }

  // Forced 2FA enrollment when switching into a tenant that requires
  // it. The modal owns the QR + confirm flow; we retry the workspace
  // activation once enrollment finishes. The user is already
  // authenticated, so we deliberately omit `setupToken` and let the
  // modal use the authenticated /auth/me/2fa/* endpoints.
  return (
    <Setup2FAModal
      open={pendingSetup != null}
      onClose={() => setPendingSetup(null)}
      onCompleted={handle2FACompleted}
    />
  )
}

export function Header() {
  const setPendingSetup = useWorkspaceStore((s) => s.setPendingSetup)

  return (
    <>
      <header className="cmp-header sticky top-0 z-10 flex items-center justify-between border-b border-border bg-background px-5 py-3 lg:static lg:z-auto lg:mx-6 lg:bg-transparent lg:px-0 lg:py-4">
        {/* Mobile: logo */}
        <div className="flex items-center gap-2 lg:hidden">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500">
            <span className="text-base font-bold text-white">B</span>
          </div>
          <span className="text-lg font-semibold text-foreground">Botlya</span>
        </div>

        {/* Desktop: breadcrumb */}
        <Breadcrumb className="hidden lg:flex" />

        {/* Right side */}
        <div className="flex items-center gap-4">
          <MobileWorkspaceSwitcher onRequires2FASetup={setPendingSetup} />
          <DesktopTenantSwitcher onRequires2FASetup={setPendingSetup} />
          <DesktopWorkspaceLabel />
          <div className="hidden lg:block">
            <NotificationsMenu />
          </div>
          <div className="hidden lg:block">
            <UserMenu />
          </div>
        </div>
      </header>
      <PendingSetup2FAGate />
    </>
  )
}
