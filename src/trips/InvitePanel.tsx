import { useEffect, useRef, useState } from 'react'
import { Copy, Link2 } from 'lucide-react'
import { getTripFirestore } from '../lib/firestore'
import {
  invitationUrl,
  inviteRoleName,
  inviteRoleDescription,
  inviteStateName,
  InviteUnavailableError,
  issueInvitation,
  listInvitations,
  newInvitationToken,
  revokeInvitation,
} from './invite-store'
import type { Invitation, InviteRole } from './invite-store'

const expiryFormat = new Intl.DateTimeFormat('zh-TW', { dateStyle: 'medium', timeStyle: 'short' })

export function InvitePanel({
  tripId,
  canWrite,
  onClose,
}: {
  tripId: string
  canWrite: boolean
  onClose: () => void
}) {
  const db = getTripFirestore()
  const [role, setRole] = useState<InviteRole>('editor')
  const [invites, setInvites] = useState<Invitation[] | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState('')
  const [busy, setBusy] = useState(false)
  const pendingIssue = useRef<{ role: InviteRole; token: string } | null>(null)
  const roleControl = useRef<HTMLSelectElement>(null)
  const address = selected ? invitationUrl(tripId, selected) : ''

  useEffect(() => {
    roleControl.current?.focus()
    let active = true
    void listInvitations(db, tripId)
      .then((invitations) => {
        if (active) setInvites(invitations)
      })
      .catch(() => {
        if (active) setError('無法讀取邀請，請確認網路後重試。')
      })
    return () => {
      active = false
    }
  }, [db, tripId])

  async function applyChange(change: () => Promise<void>) {
    if (!canWrite || busy) return
    setBusy(true)
    setError(null)
    setFeedback('')
    try {
      await change()
      setInvites(await listInvitations(db, tripId))
    } catch (cause) {
      if (cause instanceof InviteUnavailableError) {
        pendingIssue.current = null
        setError(cause.message)
      } else {
        setError('無法完成邀請操作，請確認網路後重試。')
      }
    } finally {
      setBusy(false)
    }
  }

  async function create() {
    if (!pendingIssue.current || pendingIssue.current.role !== role) {
      pendingIssue.current = { role, token: newInvitationToken() }
    }
    const { token } = pendingIssue.current
    await issueInvitation(db, tripId, role, token)
    pendingIssue.current = null
    setSelected(token)
  }

  async function copyAddress() {
    try {
      await navigator.clipboard.writeText(address)
      setFeedback('邀請連結已複製。')
    } catch {
      setFeedback('請選取欄位中的連結並手動複製。')
    }
  }

  return (
    <section className="trip-form-panel invite-panel" aria-labelledby="invite-panel-title">
      <h2 id="invite-panel-title">邀請旅伴</h2>
      <p>連結有效 7 天，可由一個登入帳號（持有此連結即可加入，請只交給預定旅伴）使用。</p>
      <label className="form-field">
        邀請角色
        <select
          ref={roleControl}
          aria-describedby="invite-role-description"
          value={role}
          onChange={(event) => setRole(event.target.value as InviteRole)}
          disabled={busy || !canWrite}
        >
          <option value="editor">編輯者</option>
          <option value="viewer">檢視者</option>
        </select>
      </label>
      <p id="invite-role-description">{inviteRoleDescription[role]}</p>
      <p>加入前可看到旅程名稱、目的地、日期及擁有者暱稱。請只分享給預定旅伴。</p>
      <div className="trip-actions">
        <button
          className="button button-primary"
          type="button"
          disabled={busy || !canWrite}
          onClick={() => void applyChange(create)}
        >
          <Link2 size={17} aria-hidden="true" /> 產生一次性連結
        </button>
        <button
          className="button button-outlined"
          type="button"
          onClick={onClose}
          disabled={busy}
        >
          關閉邀請
        </button>
      </div>
      {selected && (
        <div className="invite-address">
          <label className="form-field">
            邀請連結 <input readOnly value={address} onFocus={(event) => event.target.select()} />
          </label>
          <button
            className="button button-outlined"
            type="button"
            onClick={() => void copyAddress()}
          >
            <Copy size={16} aria-hidden="true" /> 複製連結
          </button>
        </div>
      )}
      {feedback && (
        <p className="notice notice-success" role="status">
          {feedback}
        </p>
      )}
      {error && (
        <p className="notice notice-error" role="alert">
          {error}
        </p>
      )}
      {!invites && !error && <p role="status">正在讀取邀請…</p>}
      {invites && invites.length > 0 && (
        <ul className="invite-list" aria-label="已發出的邀請">
          {invites.map((invite) => (
            <li key={invite.token}>
              <div>
                <strong>{inviteRoleName[invite.role]}</strong> · {inviteStateName[invite.state]}
                <br />
                <span>到期時間 {expiryFormat.format(invite.expiresAt)}</span>
              </div>
              {invite.state === 'available' && (
                <div className="trip-actions">
                  <button
                    type="button"
                    className="text-button"
                    disabled={busy}
                    onClick={() => setSelected(invite.token)}
                  >
                    檢視連結
                  </button>
                  <button
                    type="button"
                    className="text-button"
                    disabled={busy || !canWrite}
                    onClick={() =>
                      void applyChange(async () => {
                        await revokeInvitation(db, tripId, invite.token)
                        if (selected === invite.token) setSelected(null)
                        setFeedback('邀請已撤銷。')
                      })
                    }
                  >
                    撤銷邀請
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
