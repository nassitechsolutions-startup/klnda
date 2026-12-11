import { useLocation } from 'react-router-dom'
import { spaceGate } from '@/components/SpaceGate'
import { useSession } from '@/hooks/useSession'

/** Test stand-in for a back-office page: the real gate, then a marker once let in. */
export function SpaceGateProbe() {
  const session = useSession()
  const location = useLocation()
  return spaceGate('admin', session, location.pathname) ?? <div>Back-office</div>
}
