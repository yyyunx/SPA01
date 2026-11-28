import { lazy, Suspense, useEffect, useState } from 'react'
import { onAuthStateChanged } from 'firebase/auth'
import type { User } from 'firebase/auth'
import { Navigate, useLocation } from 'react-router-dom'
import { getFirebaseServices } from '../lib/firebase'
import { AccessForm, VerifyEmail } from './AccessForms'
import { AccountFrame } from './AccountFrame'
import { accessPath, getReturnPath } from './account-routes'
import type { AccountPage } from './account-routes'

const ProfilePage = lazy(() => import('./ProfilePage'))

type Session =
  { status: 'loading' } | { status: 'error' } | { status: 'ready'; user: User | null }

function useSession(auth: ReturnType<typeof getFirebaseServices>['auth']) {
  const [session, setSession] = useState<Session>({ status: 'loading' })
  useEffect(
    () =>
      onAuthStateChanged(
        auth,
        (user) => setSession({ status: 'ready', user }),
        () => setSession({ status: 'error' }),
      ),
    [auth],
  )
  return { session, syncSession: () => setSession({ status: 'ready', user: auth.currentUser }) }
}

function AccountFlow({
  services,
  page,
}: {
  services: ReturnType<typeof getFirebaseServices>
  page: AccountPage
}) {
  const { auth } = services
  const { session, syncSession } = useSession(auth)
  const current = useLocation()
  const next = getReturnPath(current.search)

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
    if (!user.emailVerified) return <Navigate to="/verify-email" replace />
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
  if (page === 'verify-email') {
    if (!user) return <Navigate to={accessPath('login', next)} replace />
    if (user.emailVerified) return <Navigate to={next} replace />
    return (
      <VerifyEmail
        auth={auth}
        user={user}
        next={next}
        onVerified={syncSession}
        initialFeedback={current.state ?? null}
      />
    )
  }

  if (user?.emailVerified && page !== 'forgot-password') return <Navigate to={next} replace />
  if (user && page === 'login') return <Navigate to={accessPath('verify-email', next)} replace />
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
