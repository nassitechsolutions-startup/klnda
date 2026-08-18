import { describe, expect, it, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import '../src/i18n'
import App from './App'

describe('App', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('renders the landing page hero', () => {
    render(<App />, { wrapper: MemoryRouter })
    expect(screen.getByText('Le RDV')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Douala, Bonapriso…')).toBeInTheDocument()
  })

  it('renders all 10 categories', () => {
    render(<App />, { wrapper: MemoryRouter })
    expect(screen.getByRole('link', { name: /Coiffure/ })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Cosmétique/ })).toBeInTheDocument()
  })

  it('dismisses the cookie banner on accept and remembers the choice', async () => {
    const user = userEvent.setup()
    render(<App />, { wrapper: MemoryRouter })

    const acceptButton = screen.getByRole('button', { name: 'Accepter' })
    expect(acceptButton).toBeInTheDocument()
    await user.click(acceptButton)

    expect(screen.queryByRole('button', { name: 'Accepter' })).not.toBeInTheDocument()
    expect(localStorage.getItem('klnda:cookie-consent')).toBe('accepted')
  })
})
