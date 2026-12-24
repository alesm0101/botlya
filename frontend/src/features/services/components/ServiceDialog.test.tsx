import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { http, HttpResponse } from 'msw'
import { Toaster } from 'sonner'
import i18n from '@/shared/i18n'
import type { Service, ServiceTranslation } from '@/shared/api/services'
import { makeService, makeServiceTranslation } from '@/test/factories'
import { LocationProbe } from '@/test/router'
import { captureJson, recordRequests, server } from '@/test/server'
import { ServiceDialog } from './ServiceDialog'

type Mode = Parameters<typeof ServiceDialog>[0]['mode']

function renderDialog(mode: Mode) {
  const onSaved = vi.fn()
  const onClose = vi.fn()
  render(
    <MemoryRouter initialEntries={['/services']}>
      <Toaster />
      <Routes>
        <Route path="*" element={<LocationProbe />} />
      </Routes>
      <ServiceDialog open onClose={onClose} onSaved={onSaved} mode={mode} defaultLocale="en" categories={[]} />
    </MemoryRouter>,
  )
  return { onSaved, onClose }
}

const editMode = (service: Service): Mode => ({ kind: 'edit', service, defaultTranslation: service.translations[0] })
const submit = (key: 'common.create' | 'common.save') =>
  userEvent.click(screen.getByRole('button', { name: i18n.t(key) }))

describe('ServiceDialog', () => {
  it('creates the service and its default translation, then opens it', async () => {
    const serviceBodies = captureJson('post', '/api/services/', () =>
      HttpResponse.json<Service>(makeService({ id: 's9', status: 'draft', translations: [] }), { status: 201 }))
    const trBodies = captureJson('post', '/api/services/s9/translations/', () =>
      HttpResponse.json<ServiceTranslation>(makeServiceTranslation({ name: 'Deep tissue' }), { status: 201 }))
    const { onSaved, onClose } = renderDialog({ kind: 'create' })

    await userEvent.type(screen.getByLabelText(i18n.t('services.fields.name')), 'Deep tissue')
    // The slug follows the name while it hasn't been edited by hand.
    expect(screen.getByLabelText('Slug')).toHaveValue('deep-tissue')
    await userEvent.type(screen.getByLabelText(i18n.t('services.fields.duration')), '60')
    await submit('common.create')

    await expect.poll(() => screen.getByTestId('location').textContent).toBe('/services/s9')
    expect(serviceBodies).toEqual([{
      status: 'draft', is_featured: false, category: null, price_type: '',
      price: null, price_max: null, duration_minutes: 60, capacity: null,
    }])
    expect(trBodies).toEqual([{ locale: 'en', name: 'Deep tissue', slug: 'deep-tissue' }])
    expect(onSaved).toHaveBeenCalledOnce()
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('keeps a slug edited by hand when the name changes', async () => {
    renderDialog({ kind: 'create' })
    const name = screen.getByLabelText(i18n.t('services.fields.name'))
    const slug = screen.getByLabelText('Slug')

    await userEvent.type(name, 'Massage')
    await userEvent.clear(slug)
    await userEvent.type(slug, 'relax')
    await userEvent.type(name, ' deluxe')

    expect(slug).toHaveValue('relax')
  })

  it('removes the half-created service when its translation is rejected', async () => {
    captureJson('post', '/api/services/', () =>
      HttpResponse.json<Service>(makeService({ id: 's9', translations: [] }), { status: 201 }))
    server.use(http.post('/api/services/s9/translations/', () => HttpResponse.json(
      { slug: ['A service with this slug already exists.'] }, { status: 400 },
    )))
    const requests = recordRequests()
    server.use(http.delete('/api/services/s9/', () => new HttpResponse(null, { status: 204 })))
    const { onSaved, onClose } = renderDialog({ kind: 'create' })

    await userEvent.type(screen.getByLabelText(i18n.t('services.fields.name')), 'Massage')
    await submit('common.create')

    expect(await screen.findByText('A service with this slug already exists.')).toBeInTheDocument()
    expect(requests.map((r) => `${r.method} ${r.path}`)).toContain('DELETE /services/s9/')
    expect(onSaved).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByTestId('location')).toHaveTextContent('/services')
    expect(screen.getByLabelText(i18n.t('services.fields.name'))).toHaveValue('Massage')
  })

  it('sends only the fields that changed', async () => {
    const service = makeService({ price_type: 'fixed', price: '40.00', duration_minutes: 30, capacity: 2 })
    const bodies = captureJson('patch', '/api/services/s1/', () => HttpResponse.json<Service>(service))
    const { onSaved } = renderDialog(editMode(service))

    const duration = screen.getByLabelText(i18n.t('services.fields.duration'))
    await userEvent.clear(duration)
    await userEvent.type(duration, '45')
    await submit('common.save')

    await expect.poll(() => onSaved.mock.calls.length).toBe(1)
    expect(bodies).toEqual([{ duration_minutes: 45 }])
  })

  it('asks before taking an active service off the public site', async () => {
    const service = makeService({ status: 'active' })
    const bodies = captureJson('patch', '/api/services/s1/', () => HttpResponse.json<Service>({ ...service, status: 'draft' }))
    const requests = recordRequests()
    const { onSaved } = renderDialog(editMode(service))

    await userEvent.click(screen.getByRole('switch', { name: i18n.t('services.status.active') }))
    await submit('common.save')
    let confirm = await screen.findByRole('alertdialog', { name: i18n.t('services.confirmUnpublishTitle') })
    await userEvent.click(within(confirm).getByRole('button', { name: i18n.t('common.cancel') }))
    expect(requests).toEqual([])

    await submit('common.save')
    confirm = await screen.findByRole('alertdialog', { name: i18n.t('services.confirmUnpublishTitle') })
    await userEvent.click(within(confirm).getByRole('button', { name: i18n.t('services.confirmUnpublishAction') }))

    await expect.poll(() => onSaved.mock.calls.length).toBe(1)
    expect(bodies).toEqual([{ status: 'draft' }])
  })
})
