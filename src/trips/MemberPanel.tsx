import { useEffect, useState } from 'react'
import { getTripFirestore } from '../lib/firestore'
import { memberLabel } from './member-label'
import type { InviteRole } from './invite-store'
import { changeMember, memberRoleName, observeRoster } from './member-store'
import type { MemberChange, TripMember } from './member-store'

const dateFormat = new Intl.DateTimeFormat('zh-TW', { dateStyle: 'medium' })

export function MemberPanel({
  tripId,
  canManage,
  onClose,
}: {
  tripId: string
  canManage: boolean
  onClose: () => void
}) {
  const db = getTripFirestore()
  const [members, setMembers] = useState<TripMember[] | null>(null)
  const [error, setError] = useState('')
  const [feedback, setFeedback] = useState('')
  const [busy, setBusy] = useState(false)
  const [toRemove, setToRemove] = useState<TripMember | null>(null)

  useEffect(
    () =>
      observeRoster(db, tripId, setMembers, () => {
        setMembers(null)
        setError('無法讀取成員。請確認連線與旅程權限。')
      }),
    [db, tripId],
  )

  async function update(member: TripMember, change: MemberChange) {
    setError('')
    setFeedback('')
    setBusy(true)
    try {
      await changeMember(db, tripId, member.uid, change)
      setFeedback(change.operation === 'remove' ? '已移除旅伴。' : '角色已更新。')
      setToRemove(null)
    } catch {
      setError('無法更新成員。請確認連線及目前的旅程權限。')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="trip-form-panel invite-panel" aria-labelledby="member-panel-title">
      <div className="trip-panel-heading">
        <h2 id="member-panel-title">旅程成員</h2>
        <button className="button button-outlined" type="button" onClick={onClose}>
          關閉成員管理
        </button>
      </div>
      {!error && !members && <p role="status">正在讀取成員…</p>}
      {error && (
        <p className="notice notice-error" role="alert">
          {error}
        </p>
      )}
      {feedback && (
        <p className="notice notice-success" role="status">
          {feedback}
        </p>
      )}
      {members && (
        <ul className="invite-list" aria-label="目前成員">
          {members.map((member) => (
            <li key={member.uid}>
              <div>
                <strong>{memberLabel(tripId, member.uid, member.displayName)}</strong> ·{' '}
                {memberRoleName[member.role]}
                <br />
                <span>加入日期 {dateFormat.format(member.joinedAt.toDate())}</span>
              </div>
              {member.role !== 'owner' && canManage && (
                <div className="trip-actions member-controls">
                  <select
                    aria-label={memberLabel(tripId, member.uid, member.displayName) + '的角色'}
                    value={member.role}
                    disabled={busy}
                    onChange={(event) =>
                      void update(member, {
                        operation: 'role',
                        role: event.target.value as InviteRole,
                      })
                    }
                  >
                    <option value="editor">編輯者</option>
                    <option value="viewer">檢視者</option>
                  </select>
                  <button
                    className="text-button"
                    aria-label={`移除 ${memberLabel(tripId, member.uid, member.displayName)}`}
                    type="button"
                    disabled={busy}
                    onClick={() => setToRemove(member)}
                  >
                    移除旅伴
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {toRemove && canManage && (
        <div className="trip-confirm">
          <p>
            移除 {memberLabel(tripId, toRemove.uid, toRemove.displayName)}{' '}
            後，這位旅伴將失去旅程存取權。
          </p>
          <div className="trip-actions">
            <button
              className="button button-danger"
              type="button"
              disabled={busy}
              onClick={() => void update(toRemove, { operation: 'remove' })}
            >
              確認移除
            </button>
            <button
              className="button button-outlined"
              type="button"
              disabled={busy}
              onClick={() => setToRemove(null)}
            >
              取消
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
