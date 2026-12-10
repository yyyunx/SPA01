import type { Auth } from 'firebase/auth'
import { NavLink } from 'react-router-dom'
import { PublicAccountLinks } from '../app/AccountLinks'
import { getFirebaseServices } from '../lib/firebase'
import { useSession } from './auth-session'

function CurrentLinks({ auth }: { auth: Auth }) {
  const { session } = useSession(auth)
  if (session.status === 'loading')
    return (
      <span className="header-link" role="status">
        確認帳號中…
      </span>
    )
  if (session.status === 'error') return <span role="status">暫時無法確認帳號</span>
  if (!session.user) return <PublicAccountLinks />
  return (
    <>
      <NavLink className="header-link" to="/trips">
        我的旅程
      </NavLink>
      <NavLink className="button button-header" to="/profile">
        帳號設定
      </NavLink>
    </>
  )
}

export default function SessionLinks() {
  try {
    return <CurrentLinks auth={getFirebaseServices().auth} />
  } catch {
    return <PublicAccountLinks />
  }
}
