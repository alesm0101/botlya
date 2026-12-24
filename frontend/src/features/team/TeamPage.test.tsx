import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { http, HttpResponse } from 'msw'
import { Toaster } from 'sonner'
import i18n from '@/shared/i18n'
import type { Member } from '@/shared/api/team'
import { memberLabel } from '@/shared/lib/user'
import { useAuthStore } from '@/shared/stores/auth'
import { useWorkspaceStore } from '@/shared/stores/workspace'
import { makeMember, makeUser, makeWorkspace } from '@/test/factories'
import { server } from '@/test/server'
import { confirmStepUp } from '@/test/stepUp'
import { TeamPage } from './TeamPage'

const sales = makeWorkspace({ id: 'w1', tenant: 't1', tenant_name: 'Acme', name: 'Sales' })
const inSales = [{ workspace_id: 'w1', workspace_name: 'Sales', role: 'editor' as const }]

const person = (id: string, first_name: string, overrides: Partial<Member> = {}): Member =>
  makeMember({ id, first_name, memberships: inSales, ...overrides })

const me = person('u1', 'Me', { memberships: [{ ...inSales[0], role: 'admin' }] })
const owner = person('u2', 'Olga', { is_tenant_owner: true, memberships: [] })
const ana = person('u3', 'Ana')

/** Serves the member list; each DELETE is recorded with its query and body. */
function serveTeam(members: Member[]) {
  const deletes: { url: string; body: unknown }[] = []
  let list = members
  server.use(
    http.get('/api/team/members/', () => HttpResponse.json(list)),
    http.get('/api/team/invites/', () => HttpResponse.json([])),
    http.delete('/api/team/members/:id/delete/', async ({ request, params }) => {
      const text = await request.text()
      const { pathname, search } = new URL(request.url)
      deletes.push({ url: pathname + search, body: text ? JSON.parse(text) : null })
      list = list.filter((m) => m.id !== params.id)
      return new HttpResponse(null, { status: 204 })
    }),
  )
  return deletes
}

function renderTeam(user: ReturnType<typeof makeUser>) {
  useWorkspaceStore.setState({ workspaces: [sales], activeId: 'w1' })
  useAuthStore.setState({ user })
  render(
    <MemoryRouter>
      <Toaster />
      <TeamPage />
    </MemoryRouter>,
  )
}

const actionsFor = (m: Member) => screen.queryByRole('button', { name: i18n.t('team.actionsFor', { name: memberLabel(m) }) })

async function removeVia(m: Member) {
  await userEvent.click(actionsFor(m)!)
  await userEvent.click(await screen.findByRole('menuitem', { name: i18n.t('team.removeAction') }))
  const confirm = await screen.findByRole('alertdialog')
  await userEvent.click(within(confirm).getByRole('button', { name: i18n.t('team.removeAction') }))
}

describe('TeamPage', () => {
  it('lets a workspace admin act only on members they may change', async () => {
    serveTeam([me, owner, ana])
    renderTeam(makeUser({ id: 'u1', role: 'admin', theme: 'light' }, { activeWorkspace: sales }))

    expect(await screen.findByText(ana.email)).toBeInTheDocument()
    expect(actionsFor(ana)).toBeInTheDocument()
    // Not themselves, and not a tenant owner (only owners manage owners).
    expect(actionsFor(me)).not.toBeInTheDocument()
    expect(actionsFor(owner)).not.toBeInTheDocument()
  })

  it('removes a member from this workspace only, without a password', async () => {
    const deletes = serveTeam([me, ana])
    renderTeam(makeUser({ id: 'u1', role: 'admin', theme: 'light' }, { activeWorkspace: sales }))

    await screen.findByText(ana.email)
    await removeVia(ana)

    await expect.poll(() => screen.queryByText(ana.email)).toBeNull()
    expect(deletes).toEqual([{ url: '/api/team/members/u3/delete/?workspace=w1', body: null }])
  })

  it('asks for the password before removing a tenant owner from the tenant', async () => {
    const otherOwner = person('u4', 'Pablo', { is_tenant_owner: true, memberships: [] })
    const deletes = serveTeam([otherOwner])
    renderTeam(makeUser({ id: 'u1', is_tenant_owner: true, theme: 'light' }, { activeWorkspace: sales }))

    // The Platform tab removes from the whole tenant.
    await userEvent.click(await screen.findByRole('tab', { name: i18n.t('team.tabs.platform') }))
    await screen.findByText(otherOwner.email)
    await removeVia(otherOwner)
    await confirmStepUp()

    await expect.poll(() => deletes).toEqual([{ url: '/api/team/members/u4/delete/', body: { current_password: 'secret' } }])
  })
})
