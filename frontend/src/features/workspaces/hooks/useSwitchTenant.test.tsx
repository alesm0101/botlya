import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { act, renderHook, screen } from '@testing-library/react'
import { Toaster, toast } from 'sonner'
import { http, HttpResponse } from 'msw'
import i18n from '@/shared/i18n'
import type { ActivateWorkspaceResponse } from '@/shared/api/workspaces'
import { useAuthStore } from '@/shared/stores/auth'
import { useWorkspaceStore } from '@/shared/stores/workspace'
import { makeUser, makeWorkspace, tenantEntry } from '@/test/factories'
import { recordRequests, server } from '@/test/server'
import { useSwitchTenant } from './useSwitchTenant'

const acme = makeWorkspace({ id: 'w1', tenant: 't1', tenant_name: 'Acme' })
const beta = makeWorkspace({ id: 'w2', tenant: 't2', tenant_name: 'Beta' })

function withToaster({ children }: { children: ReactNode }) {
  return (
    <>
      {children}
      <Toaster />
    </>
  )
}

function renderSwitcher(onRequires2FASetup = vi.fn()) {
  useWorkspaceStore.setState({ workspaces: [acme, beta], fetched: true })
  const { result } = renderHook(() => useSwitchTenant(onRequires2FASetup), { wrapper: withToaster })
  return { switchTenant: result.current, onRequires2FASetup }
}

describe('useSwitchTenant', () => {
  it("activates the tenant's workspace on the server and confirms with a toast", async () => {
    // A member of both tenants (that is what lets them switch), editor in w2.
    const user = makeUser(
      { role: 'editor', tenants: [tenantEntry('t1', 'Acme'), tenantEntry('t2', 'Beta')] },
      { activeWorkspace: beta },
    )
    server.use(http.post('/api/workspaces/w2/activate/', () =>
      HttpResponse.json<ActivateWorkspaceResponse>({ workspace: beta, user })))
    const requests = recordRequests()
    const { switchTenant } = renderSwitcher()

    let switched: boolean | undefined
    await act(async () => {
      switched = await switchTenant({ id: 't2', name: 'Beta' })
    })

    expect(switched).toBe(true)
    expect(requests.filter((r) => r.method === 'POST').map((r) => r.path)).toEqual(['/workspaces/w2/activate/'])
    expect(useWorkspaceStore.getState().activeId).toBe('w2')
    expect(useAuthStore.getState().user).toEqual(user)
    expect(await screen.findByText(i18n.t('tenant.toasts.switched', { name: 'Beta' }))).toBeInTheDocument()
  })

  it('hands the 2FA setup challenge to the caller instead of switching', async () => {
    // Real activate response for a logged-in user: no setup_token (the
    // backend deliberately does not mint one on this path).
    server.use(http.post('/api/workspaces/w1/activate/', () =>
      HttpResponse.json<ActivateWorkspaceResponse>({ requires_2fa_setup: true }, { status: 202 })))
    useWorkspaceStore.setState({ activeId: 'w2' })
    // Sonner renders toasts on a later macrotask, so assert the call, not the DOM.
    const success = vi.spyOn(toast, 'success')
    const { switchTenant, onRequires2FASetup } = renderSwitcher()

    let switched: boolean | undefined
    await act(async () => {
      switched = await switchTenant({ id: 't1', name: 'Acme' })
    })

    expect(switched).toBe(false)
    expect(onRequires2FASetup).toHaveBeenCalledWith({
      setupToken: undefined,
      targetWorkspaceId: 'w1',
      targetName: 'Acme',
    })
    // Still in the previous workspace, and no success toast.
    expect(useWorkspaceStore.getState().activeId).toBe('w2')
    expect(success).not.toHaveBeenCalled()
  })

  it('reports a tenant without a reachable workspace and calls nothing', async () => {
    const requests = recordRequests()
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
