import { useEffect, useRef, useState } from 'react'
import { Wallet, Coins } from 'lucide-react'
import { getTripFirestore } from '../lib/firestore'
import { observeFinanceSettings, saveFinanceSettings } from './finance-store'
import type { FinanceSettings } from './finance-store'
import { currencies, formatMoney, parseMoney } from './money'
import type { Currency } from './money'
import './finance.css'
import { ExpensePanel } from './ExpensePanel'
import { FinanceDashboard } from './FinanceDashboard'

type Reading =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; settings: FinanceSettings | null; fresh: boolean }
type Form = { revision: number; currency: Currency; budget: string }

export default function FinancePanel({
  tripId,
  viewerId,
  timeZone,
  isOwner,
  canWrite,
}: {
  tripId: string
  viewerId: string
  timeZone: string
  isOwner: boolean
  canWrite: boolean
}) {
  const db = getTripFirestore()
  const [reading, setReading] = useState<Reading>({ status: 'loading' })
  const [editing, setEditing] = useState<Form | null>(null)
  const [retry, setRetry] = useState(0)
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
  useEffect(
    () =>
      observeFinanceSettings(
        db,
        tripId,
        (settings, fresh) => setReading((previous) =>
          fresh ? { status: 'ready', settings, fresh } :
            previous.status === 'ready' ? { ...previous, fresh } : previous,
        ),
        () => setReading({ status: 'error' }),
      ),
    [db, tripId, retry],
  )
  const settings = reading.status === 'ready' ? reading.settings : null
  const form =
    editing ??
    (reading.status === 'ready' && !settings && isOwner
      ? { revision: 0, currency: 'TWD' as const, budget: '' }
      : null)
  const stale = Boolean(form && form.revision !== (settings?.revision ?? 0))
  const writable = canWrite && reading.status === 'ready' && reading.fresh
  function open() {
    setEditing({
      revision: settings?.revision ?? 0,
      currency: settings?.currency ?? 'TWD',
      budget:
        settings?.budgetMinor == null
          ? ''
          : formatMoney(settings.budgetMinor, settings.currency).slice(4).replaceAll(',', ''),
    })
    setError('')
    setSuccess('')
  }
  async function submit() {
    if (!form || !writable || busy || stale) return
    setBusy(true)
    setError('')
    setSuccess('')
    try {
      await saveFinanceSettings(db, tripId, form.revision, {
        currency: form.currency,
        budgetMinor: form.budget.trim() ? parseMoney(form.budget, form.currency) : null,
      })
      if (alive.current) {
        setEditing(null)
        setSuccess('財務設定已儲存。')
      }
    } catch (reason) {
      if (alive.current)
        setError(reason instanceof Error ? reason.message : '目前無法儲存財務設定。')
    } finally {
      if (alive.current) setBusy(false)
    }
  }
  return (
    <section aria-label="旅費分帳" className="finance-panel">
      <header className="finance-heading">
        <div>
          <p className="eyebrow">
            <Wallet size={18} aria-hidden="true" /> 旅行的每一筆
          </p>
          <h2>旅費分帳</h2>
          <p>先確認旅程幣別，再記錄實際支出與參與者。</p>
        </div>
      </header>
      {reading.status === 'loading' && <p role="status">正在讀取財務設定…</p>}
      {reading.status === 'error' && (
        <div className="notice notice-error">
          <p role="alert">無法讀取帳務，請確認權限與連線。</p>
          <button
            type="button"
            className="text-button"
            onClick={() => {
              setReading({ status: 'loading' })
              setRetry((value) => value + 1)
            }}
          >
            重新讀取財務設定
          </button>
        </div>
      )}
      {success && (
        <p role="status" className="notice notice-success">
          {success}
        </p>
      )}
      {error && (
        <p role="alert" className="notice notice-error">
          {error}
        </p>
      )}
      {reading.status === 'ready' && (
        <>
          <div className="finance-summary" role="region" aria-label="旅程預算">
            <Coins size={25} aria-hidden="true" />
            <div>
              <p>旅程總預算</p>
              <strong>
                {settings?.budgetMinor == null
                  ? '尚未設定總預算'
                  : formatMoney(settings.budgetMinor, settings.currency)}
              </strong>
              <p>
                {settings
                  ? currencies[settings.currency].name + ' · ' + settings.currency
                  : '預設新台幣，請由擁有者確認幣別。'}
              </p>
            </div>
            {isOwner && canWrite && !form && (
              <button type="button" className="button button-outlined" onClick={open}>
                編輯財務設定
              </button>
            )}
          </div>
          {!canWrite && <p className="notice">目前為唯讀狀態，無法更改帳務。</p>}
          {form && isOwner && (
            <form
              className="trip-form-panel finance-form"
              onSubmit={(event) => {
                event.preventDefault()
                void submit()
              }}
            >
              <h3>財務設定</h3>
              <p>已有支出後會鎖定幣別。總預算留白代表尚未設定上限。</p>
              <fieldset disabled={busy || !canWrite}>
                <label className="form-field">
                  旅程幣別
                  <select
                    aria-label="旅程幣別"
                    value={form.currency}
                    disabled={Boolean(settings?.expenseCount)}
                    onChange={(event) =>
                      setEditing({ ...form, currency: event.target.value as Currency })
                    }
                  >
                    {Object.entries(currencies).map(([id, { name }]) => (
                      <option key={id} value={id}>
                        {name}（{id}）
                      </option>
                    ))}
                  </select>
                </label>
                <label className="form-field">
                  旅程總預算
                  <input
                    type="text"
                    inputMode="decimal"
                    value={form.budget}
                    placeholder="例如 10000.00"
                    onChange={(event) => setEditing({ ...form, budget: event.target.value })}
                  />
                </label>
              </fieldset>
              {stale && (
                <div className="notice notice-error">
                  <p role="alert">財務設定已有新版，目前輸入尚未儲存。請重新讀取後核對。</p>
                  <button type="button" className="text-button" onClick={open}>
                    載入最新財務設定
                  </button>
                </div>
              )}
              <div className="trip-actions">
                <button
                  type="submit"
                  className="button button-primary"
                  disabled={!writable || busy || stale}
                >
                  {busy ? '正在儲存…' : '儲存財務設定'}
                </button>
                {editing && (
                  <button
                    type="button"
                    className="button button-outlined"
                    disabled={busy}
                    onClick={() => setEditing(null)}
                  >
                    取消設定
                  </button>
                )}
              </div>
            </form>
          )}
        </>
      )}
      {settings && (
        <FinanceDashboard
          tripId={tripId}
          viewerId={viewerId}
          settings={settings}
          canWrite={writable}
        />
      )}
      {settings && (
        <ExpensePanel
          tripId={tripId}
          viewerId={viewerId}
          timeZone={timeZone}
          settings={settings}
          isOwner={isOwner}
          canWrite={writable}
        />
      )}
    </section>
  )
}
