import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Toaster } from 'sonner'
import { http, HttpResponse } from 'msw'
import i18n from '@/i18n'
import type { Workspace } from '@/lib/workspaces'
import { useWorkspaceStore } from '@/stores/workspace'
import { recordRequests, server } from '@/test/server'
import { StaffPickTenant } from './StaffPickTenant'

function workspace(id: string, tenant: string, tenantName: string): Workspace {
  return { id, name: `${tenantName} ${id}`, tenant, tenant_name: tenantName } as Workspace
}

function renderPicker() {
  useWorkspaceStore.setState({
    workspaces: [
      workspace('wz', 'tz', 'Zeta'),
      workspace('wa1', 'ta', 'Acme'),
      workspace('wa2', 'ta', 'Acme'),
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
    server.use(http.post('/api/workspaces/wz/activate/', () => HttpResponse.json({
      user: { id: 'u1', email: 'staff@example.com', is_staff: true },
    })))
    const requests = recordRequests()
    renderPicker()

    await userEvent.click(screen.getByRole('button', { name: /Zeta/ }))

    expect(await screen.findByText(i18n.t('tenant.toasts.switched', { name: 'Zeta' }))).toBeInTheDocument()
    expect(requests.filter((r) => r.method === 'POST').map((r) => r.path)).toEqual(['/workspaces/wz/activate/'])
    expect(useWorkspaceStore.getState().activeId).toBe('wz')
  })
})
