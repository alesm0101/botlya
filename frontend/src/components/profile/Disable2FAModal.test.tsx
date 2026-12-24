import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18n from '@/i18n'
import { useAuthStore } from '@/stores/auth'
import { makeUser } from '@/test/factories'
import { Disable2FAModal } from './Disable2FAModal'

function renderModal(open: boolean) {
  return <Disable2FAModal open={open} onClose={() => {}} onDisabled={() => {}} />
}

describe('Disable2FAModal', () => {
  it('starts with an empty form every time it opens', async () => {
    useAuthStore.setState({ user: makeUser({ has_password: true }) })
    const { rerender } = render(renderModal(true))

    const codeLabel = i18n.t('profile.twoFactor.codeLabel')
    await userEvent.type(screen.getByLabelText(i18n.t('profile.currentPassword')), 'secret')
    await userEvent.type(screen.getByLabelText(codeLabel), '123456')
    expect(screen.getByLabelText(codeLabel)).toHaveValue('123456')

    rerender(renderModal(false))
    rerender(renderModal(true))

    expect(await screen.findByLabelText(codeLabel)).toHaveValue('')
    expect(screen.getByLabelText(i18n.t('profile.currentPassword'))).toHaveValue('')
  })
})
