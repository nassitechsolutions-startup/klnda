import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import '../../../i18n'
import { ErrorState } from './ErrorState'

describe('ErrorState', () => {
  it('renders the network-error copy and calls onRetry when clicked', async () => {
    const user = userEvent.setup()
    const onRetry = vi.fn()
    render(<ErrorState onRetry={onRetry} />)

    expect(screen.getByText('Connexion perdue.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Réessayer/ }))
    expect(onRetry).toHaveBeenCalledOnce()
  })
})
