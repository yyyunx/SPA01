import { useEffect, useState } from 'react'
import { getTripFirestore } from '../lib/firestore'
import { memberLabel } from '../trips/member-label'
import { observeRoster } from '../trips/member-store'
import type { TripMember } from '../trips/member-store'
import { formatMoney, parseMoney } from './money'
import type { Currency } from './money'
import { readRepaymentHistory, writeRepayment } from './repayment-store'
import type { Repayment, RepaymentAction, RepaymentCommand } from './repayment-store'

const actions: Record<RepaymentAction, string> = {
  register: '登記還款',
  confirm: '確認收到款項',
  reject: '拒絕登記',
  withdraw: '撤回登記',
  void: '作廢登記',
  reverse: '要求反向更正',
}
const statuses: Record<string, string> = {
  pending: '待確認',
  confirmed: '已確認',
  rejected: '已拒絕',
  withdrawn: '已撤回',
  voided: '已作廢',
}
type Attempt = { record: Repayment; action: Exclude<RepaymentAction, 'register'>; op: string }
export function RepaymentPanel({
  tripId,
  uid,
  currency,
  records,
  balance,
  canWrite,
}: {
  tripId: string
  uid: string
  currency: Currency
  records: Repayment[] | null
  balance: bigint | null
  canWrite: boolean
}) {
  const db = getTripFirestore()
  const [roster, setRoster] = useState<TripMember[] | null>(null)
  const [form, setForm] = useState<{
    id: string
    op: string
    toId: string
    amount: string
    date: string
  } | null>(null)
  const [attempt, setAttempt] = useState<Attempt | null>(null)
  const [reason, setReason] = useState(''),
    [consent, setConsent] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('')
  const [history, setHistory] = useState<{ id: string; text: string } | null>(null)
  useEffect(() => observeRoster(db, tripId, setRoster, () => setRoster(null)), [db, tripId])
  const writable = canWrite && roster !== null && records !== null
  const owner = roster?.some((m) => m.uid === uid && m.role === 'owner')
  const peers = roster?.filter((m) => m.uid !== uid && ['owner', 'editor'].includes(m.role)) ?? []
  const total = (direction: 'fromId' | 'toId') =>
    (records ?? [])
      .filter((r) => r.status === 'confirmed' && r[direction] === uid)
      .reduce((sum, r) => sum + BigInt(r.amountMinor), 0n)
  function reset() {
    setError('')
    setNotice('')
    setConsent(false)
    setReason('')
  }
  async function save() {
    if (!writable || busy || !consent) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      let command: RepaymentCommand, op: string
      if (form) {
        const paidDay = Date.parse(form.date + 'T00:00:00Z') / 86400000
        command = {
          action: 'register',
          id: form.id,
          toId: form.toId,
          currency,
          amountMinor: parseMoney(form.amount, currency),
          paidDay,
        }
        op = form.op
      } else if (attempt) {
        command =
          attempt.action === 'reverse'
            ? { action: 'reverse', id: attempt.record.id, reason }
            : {
                action: attempt.action,
                id: attempt.record.id,
                revision: attempt.record.revision,
                reason,
              }
        op = attempt.op
      } else return
      await writeRepayment(db, tripId, uid, op, command)
      setForm(null)
      setAttempt(null)
      setNotice('還款異動已儲存。')
    } catch (cause) {
      setError(
        cause instanceof Error && !('code' in cause)
          ? cause.message
          : '尚未儲存，請確認連線、權限及最新狀態後重試。',
      )
    } finally {
      setBusy(false)
    }
  }
  async function showHistory(record: Repayment) {
    setError('')
    try {
      const entries = await readRepaymentHistory(db, tripId, record.id)
      setHistory({
        id: record.id,
        text: entries
          .map((e) => {
            const explanation = e.reason
            return `第 ${e.revision} 版 · ${actions[e.action as RepaymentAction]} · ${memberLabel(tripId, e.actorId, record.memberNames[e.actorId] ?? '旅程擁有者')}${explanation ? ' · ' + explanation : ''}`
          })
          .join('\n'),
      })
    } catch {
      setError('無法讀取還款歷史，請稍後再試。')
    }
  }
  return (
    <section className="trip-form-panel" aria-label="還款與結清">
      <header className="expense-heading">
        <div>
          <h3>還款與結清</h3>
          <p>登記實際款項，由收款人確認才入帳。原始消費與還款分開保存，不串接金流。</p>
        </div>
        <button
          type="button"
          className="button button-primary"
          disabled={!writable || busy || form !== null || attempt !== null || !peers.length}
          onClick={() => {
            reset()
            setForm({
              id: crypto.randomUUID(),
              op: crypto.randomUUID(),
              toId: peers[0].uid,
              amount: '',
              date: new Date().toLocaleDateString('sv-SE'),
            })
          }}
        >
          登記還款
        </button>
      </header>
      <p>帳務紀錄供有帳務權限的旅伴讀取，確認及更正依雙方身分限制。</p>
      {balance !== null && (
        <div role="group" aria-label="我的結清狀態">
          <strong>
            {balance === 0n
              ? '目前結清'
              : balance < 0n
                ? '尚應付 ' + formatMoney(-balance, currency)
                : '尚應收 ' + formatMoney(balance, currency)}
          </strong>
          <p>
            已確認付出 {formatMoney(total('fromId'), currency)} · 收到{' '}
            {formatMoney(total('toId'), currency)}（含反向更正）
          </p>
        </div>
      )}
      {(form || attempt) && (
        <form
          aria-label="還款異動"
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <h4>{form ? '登記實際還款' : actions[attempt!.action]}</h4>
          {form && (
            <>
              <label>
                收款人
                <select
                  aria-label="收款人"
                  required
                  value={form.toId}
                  disabled={busy}
                  onChange={(e) => setForm({ ...form, toId: e.target.value })}
                >
                  {peers.map((m) => (
                    <option key={m.uid} value={m.uid}>
                      {memberLabel(tripId, m.uid, m.displayName)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                還款金額
                <input
                  aria-label="還款金額"
                  inputMode="decimal"
                  required
                  value={form.amount}
                  disabled={busy}
                  onChange={(e) => setForm({ ...form, amount: e.target.value })}
                />
              </label>
              <label>
                實際付款日期
                <input
                  aria-label="實際付款日期"
                  type="date"
                  required
                  value={form.date}
                  disabled={busy}
                  onChange={(e) => setForm({ ...form, date: e.target.value })}
                />
              </label>
            </>
          )}
          {attempt && (
            <p>
              {memberLabel(
                tripId,
                attempt.record.fromId,
                attempt.record.memberNames[attempt.record.fromId],
              )}{' '}
              →{' '}
              {memberLabel(
                tripId,
                attempt.record.toId,
                attempt.record.memberNames[attempt.record.toId],
              )}{' '}
              · {formatMoney(attempt.record.amountMinor, currency)} ·{' '}
              {attempt.action === 'reverse'
                ? '更正將新增相反方向紀錄，待另一方同意後生效。'
                : '請核對款項及目前紀錄。'}
            </p>
          )}
          {attempt && (
            <label>
              異動原因
              <input
                aria-label="異動原因"
                maxLength={300}
                required={['void', 'reverse'].includes(attempt.action)}
                value={reason}
                disabled={busy}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
          )}
          <p className="notice">
            金額高於目前應收／應付時會產生反向餘額；請依實際款項登記與確認。
          </p>
          <label>
            <input
              type="checkbox"
              checked={consent}
              disabled={busy}
              onChange={(e) => setConsent(e.target.checked)}
            />
            我已核對實際款項及異動內容
          </label>
          <div className="form-actions">
            <button
              className="button button-primary"
              disabled={!writable || busy || !consent}
              type="submit"
            >
              {busy ? '正在儲存…' : '儲存還款異動'}
            </button>
            <button
              type="button"
              className="button button-outlined"
              disabled={busy}
              onClick={() => {
                setForm(null)
                setAttempt(null)
                reset()
              }}
            >
              取消還款異動
            </button>
          </div>
        </form>
      )}
      {error && (
        <p role="alert" className="notice notice-error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="notice">
          {notice}
        </p>
      )}
      {!records ? (
        <p role="status">正在核對還款帳本…</p>
      ) : records.length === 0 ? (
        <p className="notice">尚無還款紀錄。建議轉帳不會自動入帳。</p>
      ) : (
        <ul aria-label="還款紀錄" className="expense-list">
          {records.map((record) => {
            const responder =
              record.reversesId === null
                ? uid === record.toId
                : [record.fromId, record.toId].includes(uid) && uid !== record.requestedBy
            const choices: Attempt['action'][] =
              record.status === 'pending'
                ? [
                    ...(responder ? (['confirm', 'reject'] as const) : []),
                    ...(record.requestedBy === uid ? (['withdraw'] as const) : []),
                    ...(owner ? (['void'] as const) : []),
                  ]
                : record.status === 'confirmed' &&
                    record.reversesId === null &&
                    [record.fromId, record.toId].includes(uid) &&
                    !records.some(
                      (r) =>
                        r.reversesId === record.id && ['pending', 'confirmed'].includes(r.status),
                    )
                  ? ['reverse']
                  : []
            return (
              <li key={record.id}>
                <h4>
                  {memberLabel(tripId, record.fromId, record.memberNames[record.fromId])} →{' '}
                  {memberLabel(tripId, record.toId, record.memberNames[record.toId])} ·{' '}
                  {formatMoney(record.amountMinor, currency)}
                </h4>
                <p>
                  {statuses[record.status]}
                  {record.reversesId ? ' · 反向更正' : ''} ·{' '}
                  {new Date(record.paidDay * 86400000).toISOString().slice(0, 10)}
                </p>
                {record.reason && <p>{record.reason}</p>}
                <div className="form-actions">
                  {choices.map((action) => (
                    <button
                      type="button"
                      className="button button-outlined"
                      key={action}
                      disabled={!writable || busy || !!form || !!attempt}
                      onClick={() => {
                        reset()
                        setAttempt({ record, action, op: crypto.randomUUID() })
                      }}
                    >
                      {actions[action]}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => void showHistory(record)}
                  >
                    查看還款歷史
                  </button>
                </div>
                {history?.id === record.id && (
                  <pre style={{ whiteSpace: 'pre-wrap' }}>{history.text}</pre>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
