import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import '../../../i18n'
import i18n from '../../../i18n'
import type { AdminCategory } from '../lib/adminCategoriesApi'
import { SettingsCategoriesTab } from './SettingsCategoriesTab'

const USED: AdminCategory = { id: 1, slug: 'coiffure-tresses', nameFr: 'Coiffure & tresses', nameEn: 'Hair & braids', icon: 'scissors', position: 0, isActive: true, imageUrl: null, businessCount: 4, visibleCount: 2 }
const UNUSED: AdminCategory = { id: 2, slug: 'tatouage', nameFr: 'Tatouage', nameEn: 'Tattoo', icon: 'palette', position: 1, isActive: true, imageUrl: null, businessCount: 0, visibleCount: 0 }

function json(status: number, body: unknown) {
  return new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

let calls: { method: string; path: string; body: unknown }[] = []

function stubApi(handler: (method: string, path: string, body: unknown) => Response) {
  calls = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(typeof input === 'string' ? input : input.toString()).pathname
      const method = init?.method ?? 'GET'
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
      calls.push({ method, path, body })
      return handler(method, path, body)
    }),
  )
}

beforeEach(async () => {
  await i18n.changeLanguage('fr')
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('SettingsCategoriesTab', () => {
  it('lists the categories with their counts', async () => {
    stubApi(() => json(200, { categories: [USED, UNUSED] }))
    render(<SettingsCategoriesTab notify={vi.fn()} />)

    expect(await screen.findByText('4 entreprises (2 visibles)', { exact: false })).toBeInTheDocument()
    expect(screen.getByText('0 entreprise (0 visible)', { exact: false })).toBeInTheDocument()
  })

  it('adds a category with its names and icon', async () => {
    const user = userEvent.setup()
    stubApi((method) => (method === 'POST' ? json(201, { ...UNUSED, id: 3, nameFr: 'Pâtisserie', nameEn: 'Pastry', icon: 'utensils' }) : json(200, { categories: [USED] })))
    const notify = vi.fn()
    render(<SettingsCategoriesTab notify={notify} />)
    const form = (await screen.findByRole('heading', { name: 'Nouvelle catégorie' })).closest('form')!

    await user.type(within(form).getByLabelText('Nom en français'), 'Pâtisserie')
    await user.type(within(form).getByLabelText('Nom en anglais'), 'Pastry')
    await user.click(within(form).getByRole('radio', { name: 'utensils' }))
    await user.click(within(form).getByRole('button', { name: /Ajouter la catégorie/ }))

    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ nameFr: 'Pâtisserie', nameEn: 'Pastry', icon: 'utensils' })
    expect(await screen.findByText('Pâtisserie', { selector: 'p' })).toBeInTheDocument()
    expect(notify).toHaveBeenCalledWith('check', 'Catégorie ajoutée', expect.any(String))
  })

  it('says so when the name is already taken', async () => {
    const user = userEvent.setup()
    stubApi((method) => (method === 'POST' ? json(409, { error: { code: 'CATEGORY_NAME_TAKEN', field: 'nameFr' } }) : json(200, { categories: [USED] })))
    const notify = vi.fn()
    render(<SettingsCategoriesTab notify={notify} />)
    const form = (await screen.findByRole('heading', { name: 'Nouvelle catégorie' })).closest('form')!

    await user.type(within(form).getByLabelText('Nom en français'), 'Coiffure & tresses')
    await user.type(within(form).getByLabelText('Nom en anglais'), 'Hair')
    await user.click(within(form).getByRole('button', { name: /Ajouter la catégorie/ }))

    expect(notify).toHaveBeenCalledWith('alert-circle', 'Action impossible', 'Une catégorie porte déjà ce nom.')
  })

  // A category in use is hidden, not deleted: the screen does not offer what the API refuses.
  it('offers deletion only for a category no business uses, after confirmation', async () => {
    const user = userEvent.setup()
    stubApi((method) => (method === 'DELETE' ? json(204, null) : json(200, { categories: [USED, UNUSED] })))
    render(<SettingsCategoriesTab notify={vi.fn()} />)

    expect(await screen.findByRole('button', { name: 'Supprimer Coiffure & tresses' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Supprimer Tatouage' }))
    await user.click(screen.getByRole('button', { name: 'Supprimer' }))

    expect(calls.some((c) => c.method === 'DELETE' && c.path === '/api/admin/categories/2')).toBe(true)
    expect(screen.queryByText('Tatouage', { selector: 'p' })).not.toBeInTheDocument()
  })

  it('hides a category', async () => {
    const user = userEvent.setup()
    stubApi((method) => (method === 'PATCH' ? json(200, { ...UNUSED, isActive: false }) : json(200, { categories: [UNUSED] })))
    render(<SettingsCategoriesTab notify={vi.fn()} />)

    await user.click(await screen.findByRole('button', { name: /Masquer/ }))

    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ isActive: false })
    expect(await screen.findByText('Masquée')).toBeInTheDocument()
  })
})
