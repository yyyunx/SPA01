import type { Auth } from 'firebase/auth'
import { Link } from 'react-router-dom'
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
      <Link className="header-link" to="/trips">
        我的旅程
      </Link>
      <Link className="button button-header" to="/profile">
        帳號設定
      </Link>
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
