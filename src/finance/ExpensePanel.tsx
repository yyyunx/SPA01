import { useEffect, useRef, useState } from 'react'
import { Plus, ReceiptText } from 'lucide-react'
import { getTripFirestore } from '../lib/firestore'
import { memberLabel } from '../trips/member-label'
import { observeRoster } from '../trips/member-store'
import type { TripMember } from '../trips/member-store'
import type { FinanceSettings } from './finance-store'
import { ExpenseEditor } from './ExpenseEditor'
import type { ExpenseFormDraft } from './ExpenseEditor'
import { expenseCategories } from './expense'
import { observeExpenses, readExpense, saveExpense } from './expense-store'
import type { Expense } from './expense-store'
import { formatMoney, parseMoney, splitExpense } from './money'

function calendarToday(timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date())
  return ['year', 'month', 'day']
    .map((part) => parts.find(({ type }) => type === part)!.value)
    .join('-')
}

export function ExpensePanel({
  tripId,
  viewerId,
  isOwner,
  canWrite,
  settings,
  timeZone,
}: {
  tripId: string
  viewerId: string
  isOwner: boolean
  canWrite: boolean
  settings: FinanceSettings
  timeZone: string
}) {
  const db = getTripFirestore()
  const [members, setMembers] = useState<TripMember[] | null>(null)
  const [records, setRecords] = useState<Expense[] | null>(null)
  const [membersFailed, setMembersFailed] = useState(false)
  const [expensesFailed, setExpensesFailed] = useState(false)
  const failed = membersFailed || expensesFailed
  const [retry, setRetry] = useState(0)
  const [count, setCount] = useState(50)
  const [hasMore, setHasMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [editing, setEditing] = useState<ExpenseFormDraft | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  useEffect(() => {
    const stopMembers = observeRoster(
      db,
      tripId,
      (value) => {
        setMembers(value)
        setMembersFailed(false)
      },
      () => {
        setMembers(null)
        setMembersFailed(true)
      },
    )
    const stopExpenses = observeExpenses(
      db,
      tripId,
      count,
      (value, more) => {
        setRecords(value)
        setHasMore(more)
        setLoadingMore(false)
        setExpensesFailed(false)
      },
      () => {
        setRecords(null)
        setExpensesFailed(true)
        setLoadingMore(false)
      },
    )
    return () => {
      stopMembers()
      stopExpenses()
    }
  }, [db, tripId, count, retry])
  const stale = Boolean(
    editing?.original &&
    records?.some(
      (record) => record.id === editing.id && record.revision !== editing.original!.revision,
    ),
  )
  function open() {
    setEditing({
      id: crypto.randomUUID(),
      original: null,
      currency: settings.currency,
      title: '',
      amount: '',
      category: 'food',
      payerId: viewerId,
      participants: new Set([viewerId]),
      date: calendarToday(timeZone),
    })
    setError('')
    setSuccess('')
  }
  async function edit(id: string) {
    setBusy(true)
    setError('')
    setSuccess('')
    try {
      const record = await readExpense(db, tripId, id)
      if (!record) throw new Error('找不到這筆支出。')
      if (alive.current)
        setEditing({
          id,
          original: record,
          currency: record.currency,
          title: record.title,
          amount: formatMoney(record.amountMinor, record.currency).slice(4).replaceAll(',', ''),
          category: record.category,
          payerId: record.payerId,
          participants: new Set(record.participantIds),
          date: new Date(record.spentDay * 86400000).toISOString().slice(0, 10),
        })
    } catch (reason) {
      if (alive.current) setError(reason instanceof Error ? reason.message : '無法讀取支出。')
    } finally {
      if (alive.current) setBusy(false)
    }
  }
  async function submit() {
    if (!editing || !canWrite || busy || stale || editing.currency !== settings.currency) return
    setBusy(true)
    setError('')
    setSuccess('')
    try {
      await saveExpense(
        db,
        tripId,
        viewerId,
        editing.id,
        editing.original?.revision ?? 0,
        {
          title: editing.title,
          amountMinor: parseMoney(editing.amount, editing.currency),
          category: editing.category,
          payerId: editing.payerId,
          participantIds: [...editing.participants],
          spentDay: Date.parse(editing.date + 'T00:00:00Z') / 86400000,
        },
        editing.currency,
      )
      if (alive.current) {
        setEditing(null)
        setSuccess('支出已儲存。')
      }
    } catch (reason) {
      if (alive.current)
        setError(reason instanceof Error ? reason.message : '支出未儲存，請確認連線後重試。')
    } finally {
      if (alive.current) setBusy(false)
    }
  }
  return (
    <section className="expense-panel" aria-label="支出與分攤">
      <header className="finance-heading expense-heading">
        <div>
          <h3>
            <ReceiptText size={21} aria-hidden="true" /> 支出紀錄
          </h3>
          <p>實際消費與還款分開記錄，均分餘額依穩定的旅伴順序分配。</p>
        </div>
        {canWrite && !editing && (
          <button
            type="button"
            className="button button-primary"
            disabled={busy || !members?.some(({ uid }) => uid === viewerId) || failed}
            onClick={open}
          >
            <Plus size={18} aria-hidden="true" />
            新增支出
          </button>
        )}
      </header>
      {busy && <p role="status">正在處理支出，請稍候…</p>}
      {success && (
        <p role="status" className="notice notice-success">
          {success}
        </p>
      )}
      {error && (
        <div className="notice notice-error">
          <p role="alert">{error}</p>
          {editing?.original && !stale && (
            <button
              type="button"
              className="text-button"
              disabled={busy}
              onClick={() => void edit(editing.id)}
            >
              載入最新支出
            </button>
          )}
        </div>
      )}
      {failed && (
        <div className="notice notice-error">
          <p role="alert">無法讀取支出或旅伴，已暫停編輯。</p>
          <button
            type="button"
            className="text-button"
            onClick={() => {
              setMembersFailed(false)
              setExpensesFailed(false)
              setRetry((n) => n + 1)
            }}
          >
            重新讀取支出
          </button>
        </div>
      )}
      {!records && !failed && <p role="status">正在讀取支出…</p>}
      {editing && members && (
        <ExpenseEditor
          tripId={tripId}
          draft={editing}
          members={members}
          locked={busy || failed}
          canSave={canWrite}
          stale={stale}
          currencyChanged={editing.currency !== settings.currency}
          change={setEditing}
          submit={() => void submit()}
          cancel={() => {
            setEditing(null)
            setError('')
          }}
          reload={() => void edit(editing.id)}
        />
      )}
      {records && records.length === 0 && (
        <div className="trip-empty">
          <ReceiptText size={25} aria-hidden="true" />
          <h4>把第一筆旅費記下來</h4>
          <p>尚未登記支出，只有實際儲存的消費才會列入。</p>
        </div>
      )}
      {records && records.length > 0 && (
        <>
          <p>
            已載入 {records.length} 筆，共 {settings.expenseCount} 筆支出。
          </p>
          <ul className="expense-list" aria-label="支出紀錄">
            {records.map((record) => {
              const parts = splitExpense(record.amountMinor, record.participantIds)
              return (
                <li key={record.id} className="expense-card">
                  <div className="expense-card-heading">
                    <div>
                      <p>
                        {expenseCategories[record.category]} ·{' '}
                        {new Date(record.spentDay * 86400000).toISOString().slice(0, 10)}
                      </p>
                      <h4>{record.title}</h4>
                    </div>
                    <strong>{formatMoney(record.amountMinor, record.currency)}</strong>
                  </div>
                  <p>
                    {memberLabel(tripId, record.payerId, record.memberNames[record.payerId])} 付款
                    {!record.participantIds.includes(record.payerId) ? ' · 僅代墊' : ''}
                  </p>
                  <details>
                    <summary>查看 {record.participantIds.length} 位旅伴的分攤</summary>
                    <ul>
                      {Object.entries(parts).map(([id, amount]) => (
                        <li key={id}>
                          {memberLabel(tripId, id, record.memberNames[id])} ·{' '}
                          {formatMoney(amount, record.currency)}
                        </li>
                      ))}
                    </ul>
                  </details>
                  {canWrite && (isOwner || record.createdBy === viewerId) && (
                    <button
                      type="button"
                      className="text-button"
                      disabled={busy || Boolean(editing)}
                      onClick={() => void edit(record.id)}
                    >
                      更正支出
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
          {hasMore && (
            <button
              className="button button-outlined"
              type="button"
              disabled={loadingMore}
              onClick={() => {
                setLoadingMore(true)
                setCount((n) => n + 50)
              }}
            >
              {loadingMore ? '正在載入…' : '再載入 50 筆支出'}
            </button>
          )}
        </>
      )}
    </section>
  )
}
