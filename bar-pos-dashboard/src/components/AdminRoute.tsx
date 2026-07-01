import { Navigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'

type Props = { children: React.ReactNode }

/** Solo usuarios con rol `admin` o `super` (panel), no meseros POS. */
export function AdminRoute({ children }: Props) {
  const { user } = useAuth()
  if (!user?.role || !['admin', 'super'].includes(user.role)) {
    return <Navigate to="/" replace />
  }
  return <>{children}</>
}
