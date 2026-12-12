import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { act, renderHook, screen } from '@testing-library/react'
import { Toaster } from 'sonner'
import i18n from '@/i18n'
import type { Workspace } from '@/lib/workspaces'
import { useWorkspaceStore } from '@/stores/workspace'
import { mockFetch } from '@/test/fetch-mock'
import { useSwitchTenant } from './useSwitchTenant'

function workspace(id: string, tenant: string, tenantName: string): Workspace {
  return { id, name: `${tenantName} site`, tenant, tenant_name: tenantName } as Workspace
}

function withToaster({ children }: { children: ReactNode }) {
  return (
    <>
      {children}
      <Toaster />
    </>
  )
}

function renderSwitcher(onRequires2FASetup = vi.fn()) {
  useWorkspaceStore.setState({
    workspaces: [workspace('w1', 't1', 'Acme'), workspace('w2', 't2', 'Beta')],
    fetched: true,
  })
  const { result } = renderHook(() => useSwitchTenant(onRequires2FASetup), { wrapper: withToaster })
  return { switchTenant: result.current, onRequires2FASetup }
}

describe('useSwitchTenant', () => {
  it("activates the tenant's workspace on the server and confirms with a toast", async () => {
    const { requests } = mockFetch({
      'POST /workspaces/w2/activate/': { body: { user: { id: 'u1', email: 'staff@example.com' } } },
    })
    const { switchTenant } = renderSwitcher()

    let switched: boolean | undefined
    await act(async () => {
      switched = await switchTenant({ id: 't2', name: 'Beta' })
    })

    expect(switched).toBe(true)
    expect(requests.some((r) => r.method === 'POST' && r.path === '/workspaces/w2/activate/')).toBe(true)
    expect(useWorkspaceStore.getState().activeId).toBe('w2')
    expect(await screen.findByText(i18n.t('tenant.toasts.switched', { name: 'Beta' }))).toBeInTheDocument()
  })

  it('hands the 2FA setup challenge to the caller instead of switching', async () => {
    mockFetch({
      'POST /workspaces/w1/activate/': { status: 202, body: { requires_2fa_setup: true, setup_token: 'setup-1' } },
    })
    const { switchTenant, onRequires2FASetup } = renderSwitcher()

    let switched: boolean | undefined
    await act(async () => {
      switched = await switchTenant({ id: 't1', name: 'Acme' })
    })

    expect(switched).toBe(false)
    expect(onRequires2FASetup).toHaveBeenCalledWith({
      setupToken: 'setup-1',
      targetWorkspaceId: 'w1',
      targetName: 'Acme',
    })
    expect(useWorkspaceStore.getState().activeId).toBeNull()
  })

  it('reports a tenant without a reachable workspace and calls nothing', async () => {
    const { requests } = mockFetch({})
    const { switchTenant } = renderSwitcher()

    let switched: boolean | undefined
    await act(async () => {
      switched = await switchTenant({ id: 't9', name: 'Ghost' })
    })

    expect(switched).toBe(false)
    expect(requests).toEqual([])
    expect(await screen.findByText(i18n.t('tenant.toasts.noWorkspace'))).toBeInTheDocument()
  })
})
