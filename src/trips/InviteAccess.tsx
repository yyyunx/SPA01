import { useEffect, useState } from 'react'
import type { User } from 'firebase/auth'
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'
import { AccountFrame } from '../account/AccountFrame'
import { accessPath } from '../account/account-routes'
import { useSession } from '../account/auth-session'
import { getFirebaseServices } from '../lib/firebase'
import { getTripFirestore } from '../lib/firestore'
import {
  getInvitation,
  getInvitationPreview,
  InviteUnavailableError,
  inviteRoleDescription,
  inviteRoleName,
  inviteStateName,
  redeemInvitation,
} from './invite-store'
import type { Invitation } from './invite-store'

function InvitePreview({ tripId, token, user }: { tripId: string; token: string; user: User }) {
  const db = getTripFirestore()
  const navigate = useNavigate()
  const [invite, setInvite] = useState<Invitation | null | undefined>(undefined)
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof getInvitationPreview>>>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let active = true
    void getInvitation(db, tripId, token)
      .then(async (result) => {
        if (result?.state === 'available') {
          const info = await getInvitationPreview(db, tripId, token)
          if (active) setPreview(info)
        }
        if (active) setInvite(result)
      })
      .catch((cause: unknown) => {
        if (active)
          setError(
            cause instanceof InviteUnavailableError
              ? cause.message
              : '無法讀取邀請，請確認連線或連結。',
          )
      })
    return () => {
      active = false
    }
  }, [db, tripId, token])

  async function join() {
    setBusy(true)
    setError(null)
    try {
      await redeemInvitation(db, tripId, token, user)
      navigate('/trips/' + tripId, { replace: true })
    } catch (cause) {
      if (cause instanceof InviteUnavailableError) setInvite(undefined)
      setError(
        cause instanceof InviteUnavailableError
          ? cause.message
          : '未能加入旅程，請檢查連線後重試。',
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <AccountFrame title="旅程邀請">
      {!error && invite === undefined && <p role="status">正在確認邀請…</p>}
      {!error && invite === null && (
        <p className="notice notice-error" role="alert">
          找不到這份邀請。
        </p>
      )}
      {error && (
        <p className="notice notice-error" role="alert">
          {error}
        </p>
      )}
      {invite && invite.state !== 'available' && (
        <p className="notice notice-error" role="alert">
          {inviteStateName[invite.state]}
        </p>
      )}
      {invite?.state === 'available' && (
        <div className="form-stack">
          {preview ? (
            <section aria-label="邀請旅程摘要">
              <h2>{preview.name}</h2>
              <p>
                {preview.destination} · {inviteDate(preview.startDay)} 至{' '}
                {inviteDate(preview.endDay)}
              </p>
              <p>邀請者 · {preview.inviterName}（擁有者）</p>
              <p>這是發出邀請時的摘要。</p>
            </section>
          ) : (
            <p>這是舊版邀請。請先向邀請者確認旅程，或請對方重新產生含摘要的連結。</p>
          )}
          <p>
            你將以 <strong>{inviteRoleName[invite.role]}</strong> 身分加入。
          </p>
          <p>{inviteRoleDescription[invite.role]}</p>
          <button
            type="button"
            className="button button-primary"
            disabled={busy}
            onClick={() => void join()}
          >
            {busy ? '正在加入…' : '確認加入旅程'}
          </button>
        </div>
      )}
      <Link className="context-link" to="/trips">
        返回我的旅程
      </Link>
    </AccountFrame>
  )
}

function inviteDate(day: number) {
  return new Date(day * 86400000).toISOString().slice(0, 10)
}

function InviteSession({ services }: { services: ReturnType<typeof getFirebaseServices> }) {
  const { session } = useSession(services.auth)
  const location = useLocation()
  const { tripId, token } = useParams()
  if (!tripId || !token) {
    return (
      <AccountFrame title="找不到這份邀請。">
        <Link to="/trips">返回我的旅程</Link>
      </AccountFrame>
    )
  }
  if (session.status === 'loading')
    return (
      <AccountFrame title="旅程邀請">
        <p role="status">正在確認登入狀態…</p>
      </AccountFrame>
    )
  if (session.status === 'error')
    return (
      <AccountFrame title="旅程邀請">
        <p role="alert">無法確認登入狀態。</p>
      </AccountFrame>
    )
  if (!session.user) return <Navigate to={accessPath('login', location.pathname)} replace />
  return (
    <InvitePreview
      key={session.user.uid + ':' + tripId + ':' + token}
      tripId={tripId}
      token={token}
      user={session.user}
    />
  )
}

export default function InviteAccess() {
  let services: ReturnType<typeof getFirebaseServices>
  try {
    services = getFirebaseServices()
  } catch {
    return (
      <AccountFrame title="邀請服務暫時無法使用">
        <Link to="/trips">返回我的旅程</Link>
      </AccountFrame>
    )
  }
  return <InviteSession services={services} />
}
