import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { http, HttpResponse } from 'msw'
import i18n from '@/shared/i18n'
import type { Invite, Member } from '@/shared/api/team'
import { useAuthStore } from '@/shared/stores/auth'
import { makeMember, makeUser, makeWorkspace } from '@/test/factories'
import { captureJson, recordRequests, server } from '@/test/server'
import { confirmStepUp } from '@/test/stepUp'
import { EditMemberModal } from './EditMemberModal'
import { InviteMemberModal } from './InviteMemberModal'

const sales = makeWorkspace({ id: 'w1', tenant: 't1', tenant_name: 'Acme', name: 'Sales' })
const support = makeWorkspace({ id: 'w2', tenant: 't1', tenant_name: 'Acme', name: 'Support' })

const invite = (body: Partial<Invite>): Invite => ({
  id: 'i1', email: body.email ?? 'new@example.com', is_tenant_owner: Boolean(body.is_tenant_owner),
  invited_by_email: 'owner@example.com', workspace_roles: [], expires_at: '2026-02-01T00:00:00Z',
  status: 'pending', created_at: '2026-01-01T00:00:00Z',
})

const member = makeMember

async function pickRole(workspace: string, role: 'viewer' | 'editor' | 'admin') {
  await userEvent.click(screen.getByRole('combobox', { name: i18n.t('team.roleFor', { workspace }) }))
  await userEvent.click(await screen.findByRole('option', { name: role }))
}

beforeEach(() => {
  useAuthStore.setState({ user: makeUser({ is_tenant_owner: true, theme: 'light' }, { activeWorkspace: sales }) })
})

describe('InviteMemberModal', () => {
  function renderInvite({ canPromote = false } = {}) {
    const onCreated = vi.fn()
    const onClose = vi.fn()
    render(
      <MemoryRouter>
        <InviteMemberModal
          open onClose={onClose} onCreated={onCreated}
          availableWorkspaces={[sales, support]} presetWorkspaceId="w1" canPromote={canPromote}
        />
      </MemoryRouter>,
    )
    return { onCreated, onClose }
  }
  const email = () => screen.getByLabelText(i18n.t('team.invites.emailLabel'))
  const send = () => userEvent.click(screen.getByRole('button', { name: i18n.t('team.invites.submit') }))

  it('invites to the ticked workspaces with the chosen roles', async () => {
    const bodies = captureJson('post', '/api/team/invites/', (body: Partial<Invite>) => HttpResponse.json(invite(body), { status: 201 }))
    const { onCreated, onClose } = renderInvite()

    await userEvent.type(email(), ' new@example.com ')
    await userEvent.click(screen.getByRole('checkbox', { name: 'Support' }))
    await pickRole('Support', 'editor')
    await send()

    await expect.poll(() => onCreated.mock.calls.length).toBe(1)
    expect(bodies).toEqual([{
      email: 'new@example.com',
      is_tenant_owner: false,
      memberships: [{ workspace_id: 'w1', role: 'viewer' }, { workspace_id: 'w2', role: 'editor' }],
    }])
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('needs a workspace unless the invite is for a tenant owner', async () => {
    const requests = recordRequests()
    renderInvite()

    await userEvent.type(email(), 'new@example.com')
    await userEvent.click(screen.getByRole('checkbox', { name: 'Sales' })) // untick the preset
    await send()

    expect(await screen.findByText(i18n.t('team.invites.atLeastOneRequired'))).toBeInTheDocument()
    expect(requests).toEqual([])
  })

  it('asks for the password before inviting a tenant owner', async () => {
    const bodies = captureJson('post', '/api/team/invites/', (body: Partial<Invite>) => HttpResponse.json(invite(body), { status: 201 }))
    const { onCreated } = renderInvite({ canPromote: true })

    await userEvent.type(email(), 'boss@example.com')
    await userEvent.click(screen.getByRole('checkbox', { name: i18n.t('team.invites.ownerLabel') }))
    await userEvent.click(screen.getByRole('checkbox', { name: 'Sales' }))
    await send()
    await confirmStepUp()

    await expect.poll(() => onCreated.mock.calls.length).toBe(1)
    expect(bodies).toEqual([{ email: 'boss@example.com', is_tenant_owner: true, memberships: [], current_password: 'secret' }])
  })

  it('shows an existing member, translated, on the email field', async () => {
    // The backend's real reply: its own English text plus a code the UI translates.
    server.use(http.post('/api/team/invites/', () => HttpResponse.json(
      { email: 'Backend wording.', code: 'member_exists' }, { status: 400 },
    )))
    const { onCreated } = renderInvite()

    await userEvent.type(email(), 'ana@example.com')
    await send()

    expect(await screen.findByText(i18n.t('errors.memberExists'))).toBeInTheDocument()
    expect(screen.queryByText('Backend wording.')).not.toBeInTheDocument()
    expect(email()).toHaveAttribute('aria-invalid', 'true')
    expect(onCreated).not.toHaveBeenCalled()
  })
})

describe('EditMemberModal', () => {
  function renderEdit(target: Member, { canPromote = false, adminOf = ['w1'] } = {}) {
    const onSaved = vi.fn()
    render(
      <MemoryRouter>
        <EditMemberModal
          open onClose={vi.fn()} onSaved={onSaved} member={target}
          allWorkspaces={[sales, support]} adminWorkspaceIds={new Set(adminOf)} canPromote={canPromote}
        />
      </MemoryRouter>,
    )
    return { onSaved }
  }
  const save = () => userEvent.click(screen.getByRole('button', { name: i18n.t('common.save') }))

  it('sends only the workspaces the editor administers, so others are kept', async () => {
    const target = member({ memberships: [
      { workspace_id: 'w1', workspace_name: 'Sales', role: 'viewer' },
      { workspace_id: 'w2', workspace_name: 'Support', role: 'admin' },
    ] })
    const bodies = captureJson('patch', '/api/team/members/u2/', () => HttpResponse.json(target))
    const { onSaved } = renderEdit(target)

    // Support is read-only for this editor.
    expect(screen.getByRole('checkbox', { name: 'Support' })).toHaveAttribute('aria-disabled', 'true')
    await pickRole('Sales', 'editor')
    await save()

    await expect.poll(() => onSaved.mock.calls.length).toBe(1)
    expect(bodies).toEqual([{ memberships: [{ workspace_id: 'w1', role: 'editor' }] }])
  })

  it('removes a membership by unticking it, without a password', async () => {
    const target = member({ memberships: [{ workspace_id: 'w1', workspace_name: 'Sales', role: 'viewer' }] })
    const bodies = captureJson('patch', '/api/team/members/u2/', () => HttpResponse.json(target))
    const { onSaved } = renderEdit(target, { canPromote: true, adminOf: ['w1', 'w2'] })

    await userEvent.click(screen.getByRole('checkbox', { name: 'Sales' }))
    await save()

    await expect.poll(() => onSaved.mock.calls.length).toBe(1)
    expect(bodies).toEqual([{ memberships: [] }])
    expect(screen.queryByLabelText(i18n.t('profile.currentPassword'))).not.toBeInTheDocument()
  })

  it('asks for the password before demoting a tenant owner', async () => {
    const target = member({ is_tenant_owner: true })
    const bodies = captureJson('patch', '/api/team/members/u2/', () => HttpResponse.json({ ...target, is_tenant_owner: false }))
    const { onSaved } = renderEdit(target, { canPromote: true, adminOf: ['w1', 'w2'] })

    await userEvent.click(screen.getByRole('checkbox', { name: i18n.t('team.editor.ownerLabel') }))
    await userEvent.click(screen.getByRole('checkbox', { name: 'Sales' }))
    await save()
    await confirmStepUp()

    await expect.poll(() => onSaved.mock.calls.length).toBe(1)
    expect(bodies).toEqual([{
      is_tenant_owner: false,
      memberships: [{ workspace_id: 'w1', role: 'viewer' }],
      current_password: 'secret',
    }])
  })
})
