import { lazy, Suspense } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { getFirebaseServices } from '../lib/firebase'
import { AccessForm } from './AccessForms'
import { AccountFrame } from './AccountFrame'
import { getReturnPath } from './account-routes'
import type { AccountPage } from './account-routes'
import { useSession } from './auth-session'

const ProfilePage = lazy(() => import('./ProfilePage'))

function AccountFlow({
  services,
  page,
}: {
  services: ReturnType<typeof getFirebaseServices>
  page: AccountPage
}) {
  const { auth } = services
  const { session } = useSession(auth)
  const current = useLocation()
  const next = getReturnPath(current.search, current.state)
  if (new URLSearchParams(current.search).has('next')) {
    return <Navigate to={current.pathname} state={{ returnTo: next }} replace />
  }

  if (session.status === 'loading') {
    return (
      <AccountFrame title="正在確認登入狀態">
        <p role="status">正在連線…</p>
      </AccountFrame>
    )
  }
  if (session.status === 'error') {
    return (
      <AccountFrame title="無法確認登入狀態">
        <p className="notice notice-error" role="alert">
          請檢查網路後重新整理。
        </p>
        <button
          className="button button-primary"
          type="button"
          onClick={() => window.location.reload()}
        >
          重新整理
        </button>
      </AccountFrame>
    )
  }

  const user = session.user
  if (page === 'profile') {
    if (!user) return <Navigate to="/login" replace />
    return (
      <Suspense
        fallback={
          <AccountFrame title="正在載入帳號">
            <p role="status">正在連線…</p>
          </AccountFrame>
        }
      >
        <ProfilePage key={user.uid} auth={auth} user={user} />
      </Suspense>
    )
  }
  if (user && page !== 'forgot-password') return <Navigate to={next} replace />
  return <AccessForm key={page} auth={auth} next={next} mode={page} />
}

export default function Account({ page }: { page: AccountPage }) {
  let services: ReturnType<typeof getFirebaseServices>
  try {
    services = getFirebaseServices()
  } catch {
    return (
      <AccountFrame title="登入服務暫時無法使用">
        <p className="notice notice-error" role="alert">
          請稍後再試。
        </p>
      </AccountFrame>
    )
  }
  return <AccountFlow services={services} page={page} />
}
