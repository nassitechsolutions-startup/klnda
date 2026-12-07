import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import * as authApi from '@/features/auth/lib/authApi'
import { useSession } from '@/hooks/useSession'

/**
 * Logs out on the server first, then here. A logout the server never confirmed (a lost request)
 * leaves the session alive: the person is told so and stays where they are, rather than being shown
 * a login page while the old account is still signed in on this phone (a shared phone hands it to
 * the next person).
 */
export function useLogout() {
  const session = useSession()
  const navigate = useNavigate()
  const [failed, setFailed] = useState(false)
  const [pending, setPending] = useState(false)

  async function logout() {
    setFailed(false)
    setPending(true)
    try {
      await authApi.logout()
    } catch {
      setFailed(true)
      setPending(false)
      return
    }
    setPending(false)
    session.signOut?.()
    navigate('/connexion')
  }

  return { logout, failed, pending }
}
