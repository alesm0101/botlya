import { screen } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'
import i18n from '@/shared/i18n'

/** Walks the open Setup2FAModal: types the code, confirms, then (unless
 *  `untilConfirm`) acknowledges the recovery codes and closes. */
export async function completeTwoFactorSetup(user: UserEvent, { code = '123456', untilConfirm = false } = {}) {
  await user.type(await screen.findByLabelText(i18n.t('profile.twoFactor.codeLabel')), code)
  await user.click(screen.getByRole('button', { name: i18n.t('profile.twoFactor.confirm') }))
  if (untilConfirm) return
  await user.click(await screen.findByRole('checkbox', { name: i18n.t('profile.twoFactor.acknowledgement') }))
  await user.click(screen.getByRole('button', { name: i18n.t('profile.twoFactor.done') }))
}
