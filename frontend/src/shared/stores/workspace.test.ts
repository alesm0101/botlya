import { describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import type { ActivateWorkspaceResponse, Workspace } from '@/shared/api/workspaces'
import { useAuthStore } from '@/shared/stores/auth'
import { useWorkspaceStore } from '@/shared/stores/workspace'
import { makeUser, makeWorkspace } from '@/test/factories'
import { recordRequests, server } from '@/test/server'

const first = makeWorkspace({ id: 'w1', tenant: 't1', tenant_name: 'Acme' })
const second = makeWorkspace({ id: 'w2', tenant: 't1', tenant_name: 'Acme' })

function serveList(list: Workspace[]) {
  server.use(http.get('/api/workspaces/', () => HttpResponse.json(list)))
}

const activated = (ws: Workspace): ActivateWorkspaceResponse =>
  ({ workspace: ws, user: makeUser({ role: 'editor' }, { activeWorkspace: ws }) })

const posts = (requests: ReturnType<typeof recordRequests>) =>
  requests.filter((r) => r.method === 'POST').map((r) => r.path)

describe('workspace store: loading the list', () => {
  it("activates a regular user's first workspace on the server", async () => {
    useAuthStore.setState({ user: makeUser() })
    serveList([first, second])
    server.use(http.post('/api/workspaces/w1/activate/', () => HttpResponse.json(activated(first))))

    await useWorkspaceStore.getState().fetchWorkspaces()

    expect(useWorkspaceStore.getState().activeId).toBe('w1')
    // The session now carries the workspace's role and tenant.
    expect(useAuthStore.getState().user).toMatchObject({ role: 'editor', active_workspace_id: 'w1', tenant_id: 't1' })
  })

  it('picks nothing for platform staff, who choose a tenant first', async () => {
    useAuthStore.setState({ user: makeUser({ is_staff: true }) })
    serveList([first])
    const requests = recordRequests()

    await useWorkspaceStore.getState().fetchWorkspaces()

    expect(useWorkspaceStore.getState().activeId).toBeNull()
    expect(posts(requests)).toEqual([])
  })

  it('drops a selection that is no longer in the list and activates another', async () => {
    useAuthStore.setState({ user: makeUser() })
    useWorkspaceStore.setState({ activeId: 'gone' })
    serveList([second])
    server.use(http.post('/api/workspaces/w2/activate/', () => HttpResponse.json(activated(second))))

    await useWorkspaceStore.getState().fetchWorkspaces()

    expect(useWorkspaceStore.getState().activeId).toBe('w2')
  })

  it('selects nothing locally when the activation fails, and offers a retry', async () => {
    useAuthStore.setState({ user: makeUser() })
    serveList([first])
    server.use(http.post('/api/workspaces/w1/activate/', () => HttpResponse.json(
      { detail: 'This tenant is suspended.', code: 'tenant_inactive' }, { status: 403 },
    )))

    await useWorkspaceStore.getState().fetchWorkspaces()

    expect(useWorkspaceStore.getState()).toMatchObject({ activeId: null, activationFailed: true })
  })

  it('holds the activation for 2FA setup when the tenant requires it', async () => {
    const user = makeUser()
    useAuthStore.setState({ user })
    serveList([first])
    server.use(http.post('/api/workspaces/w1/activate/', () => HttpResponse.json(
      { requires_2fa_setup: true }, { status: 202 },
    )))

    await useWorkspaceStore.getState().fetchWorkspaces()

    const { activeId, pendingSetup } = useWorkspaceStore.getState()
    expect(activeId).toBeNull()
    expect(pendingSetup).toMatchObject({ targetWorkspaceId: 'w1' })
    expect(pendingSetup?.setupToken).toBeUndefined()
    // The session stays as it was until enrollment finishes.
    expect(useAuthStore.getState().user).toBe(user)
  })
})
