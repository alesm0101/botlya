import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useTranslation } from 'react-i18next'
import { MemoryRouter, Route, Routes } from 'react-router'
import i18n from '@/shared/i18n'
import { AuthLayout } from './AuthLayout'

function LoginTitle() {
  const { t } = useTranslation()
  return <h1>{t('auth.login.title')}</h1>
}

function renderLoginLayout() {
  return render(
    <MemoryRouter initialEntries={['/login']}>
      <Routes>
        <Route element={<AuthLayout />}>
          <Route path="/login" element={<LoginTitle />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
}

describe('LanguageSwitcher on the logged-out pages', () => {
  it('switches the page to Spanish and remembers it in this browser', async () => {
    await i18n.changeLanguage('en')
    const user = userEvent.setup()
    renderLoginLayout()
    expect(screen.getByRole('heading', { name: 'Login' })).toBeInTheDocument()

    await user.click(screen.getByRole('combobox', { name: 'Language' }))
    await user.click(await screen.findByRole('option', { name: 'Español' }))

    expect(await screen.findByRole('heading', { name: 'Iniciar sesión' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Idioma' })).toHaveTextContent('Español')
    expect(localStorage.getItem('ui_locale')).toBe('es')
  })

  it('only offers the languages the app ships', async () => {
    await i18n.changeLanguage('es')
    const user = userEvent.setup()
    renderLoginLayout()

    await user.click(screen.getByRole('combobox', { name: 'Idioma' }))
    const options = await screen.findAllByRole('option')
    expect(options.map((o) => o.textContent)).toEqual(['Español', 'Català', 'English'])
  })
})
