import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18n from '@/shared/i18n'

/** Answers the `useStepUp` password dialog: types `password` and confirms. */
export async function confirmStepUp(password = 'secret') {
  await userEvent.type(await screen.findByLabelText(i18n.t('profile.currentPassword')), password)
  await userEvent.click(screen.getByRole('button', { name: i18n.t('stepUp.confirm') }))
}
