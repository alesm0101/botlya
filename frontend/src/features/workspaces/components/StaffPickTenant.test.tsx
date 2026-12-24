import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Toaster } from 'sonner'
import { http, HttpResponse } from 'msw'
import i18n from '@/shared/i18n'
import type { ActivateWorkspaceResponse } from '@/shared/api/workspaces'
import { useWorkspaceStore } from '@/shared/stores/workspace'
import { makeUser, makeWorkspace } from '@/test/factories'
import { recordRequests, server } from '@/test/server'
import { StaffPickTenant } from './StaffPickTenant'

const zeta = makeWorkspace({ id: 'wz', tenant: 'tz', tenant_name: 'Zeta' })

function renderPicker() {
  useWorkspaceStore.setState({
    workspaces: [
      zeta,
      makeWorkspace({ id: 'wa1', tenant: 'ta', tenant_name: 'Acme' }),
      makeWorkspace({ id: 'wa2', tenant: 'ta', tenant_name: 'Acme' }),
    ],
    fetched: true,
  })
  render(
    <>
      <StaffPickTenant />
      <Toaster />
    </>,
  )
}

describe('StaffPickTenant', () => {
  it('offers one choice per tenant, alphabetically, with its workspace count', () => {
    renderPicker()

    const choices = screen.getAllByRole('button')
    expect(choices).toHaveLength(2)
    expect(within(choices[0]).getByText('Acme')).toBeInTheDocument()
    expect(within(choices[0]).getByText(i18n.t('staffPickTenant.workspaceCount', { count: 2 }))).toBeInTheDocument()
    expect(within(choices[1]).getByText('Zeta')).toBeInTheDocument()
    expect(within(choices[1]).getByText(i18n.t('staffPickTenant.workspaceCount', { count: 1 }))).toBeInTheDocument()
  })

  it("activates the picked tenant's workspace on the server and confirms it", async () => {
    server.use(http.post('/api/workspaces/wz/activate/', () =>
      HttpResponse.json<ActivateWorkspaceResponse>({
        workspace: zeta,
        // Platform staff with no membership in Zeta: the backend lists no tenants.
        user: makeUser({ is_staff: true }, { activeWorkspace: zeta, member: false }),
      })))
    const requests = recordRequests()
    const user = userEvent.setup()
    renderPicker()

    await user.click(screen.getByRole('button', { name: /Zeta/ }))

    expect(await screen.findByText(i18n.t('tenant.toasts.switched', { name: 'Zeta' }))).toBeInTheDocument()
    expect(requests.filter((r) => r.method === 'POST').map((r) => r.path)).toEqual(['/workspaces/wz/activate/'])
    expect(useWorkspaceStore.getState().activeId).toBe('wz')
  })
})
