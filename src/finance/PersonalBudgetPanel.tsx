import { useEffect, useRef, useState } from 'react'
import { getTripFirestore } from '../lib/firestore'
import { formatMoney, parseMoney } from './money'
import type { Currency } from './money'
import { observePersonalBudget, savePersonalBudget } from './personal-budget-store'
import type { PersonalBudget } from './personal-budget-store'
import { personalBudgetProgress } from './personal-budget'

export function PersonalBudgetPanel({
  tripId,
  uid,
  currency,
  owed,
  canWrite,
}: {
  tripId: string
  uid: string
  currency: Currency
  owed: bigint | null
  canWrite: boolean
}) {
  const db = getTripFirestore()
  const [reading, setReading] = useState<{
    budget: PersonalBudget | null
    fresh: boolean
  } | null>(null)
  const [retry, setRetry] = useState(0)
  const [failed, setFailed] = useState(false)
  const [form, setForm] = useState<{ revision: number; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  useEffect(
    () =>
      observePersonalBudget(
        db,
        tripId,
        uid,
        (budget, fresh) => {
          setReading({ budget, fresh })
          setFailed(false)
        },
        () => {
          setReading(null)
          setFailed(true)
        },
      ),
    [db, tripId, uid, retry],
  )
  const budget = reading?.budget ?? null
  const mismatch = budget !== null && budget.currency !== currency
  const limit = mismatch ? null : (budget?.amountMinor ?? null)
  const progress = owed === null ? null : personalBudgetProgress(limit, owed)
  const stale = form !== null && form.revision !== (budget?.revision ?? 0)
  const writable = canWrite && reading?.fresh === true
  function open() {
    setForm({
      revision: budget?.revision ?? 0,
      text: limit === null ? '' : formatMoney(limit, currency).slice(4).replaceAll(',', ''),
    })
    setError('')
    setNotice('')
  }
  async function save() {
    if (!form || !writable || stale || busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await savePersonalBudget(
        db,
        tripId,
        uid,
        form.revision,
        currency,
        form.text.trim() ? parseMoney(form.text, currency) : null,
      )
      if (alive.current) {
        setForm(null)
        setNotice('個人預算已儲存。')
      }
    } catch (reason) {
      if (alive.current)
        setError(
          reason instanceof Error && !('code' in reason)
            ? reason.message
            : '個人預算尚未儲存，請確認權限與連線。',
        )
    } finally {
      if (alive.current) setBusy(false)
    }
  }
  return (
    <section className="trip-form-panel personal-budget" aria-label="我的個人預算">
      <h3>我的個人預算</h3>
      <p>
        只供本人存取，其他旅程成員（含擁有者）無權讀寫。使用額依本人應分攤消費，代墊與還款不減少使用額。
      </p>
      {failed ? (
        <>
          <p className="notice notice-error" role="alert">
            無法讀取個人預算。
          </p>
          <button
            className="button button-outlined"
            type="button"
            onClick={() => setRetry((value) => value + 1)}
          >
            重新讀取個人預算
          </button>
        </>
      ) : !reading?.fresh ? (
        <p role="status">正在確認個人預算與連線…</p>
      ) : (
        <>
          {mismatch && (
            <p className="notice">
              原預算為{' '}
              {budget.amountMinor === null
                ? '未設定'
                : formatMoney(budget.amountMinor, budget.currency)}
              ，旅程幣別已改為 {currency}；不自動換算，請重新設定。
            </p>
          )}
          <p>
            個人上限：
            <strong>{limit === null ? '未設定個人上限' : formatMoney(limit, currency)}</strong>
          </p>
          {progress ? (
            <div className="finance-stats">
              <div className="finance-stat" role="group" aria-label="本人應負擔">
                <p>本人應負擔</p>
                <strong>{formatMoney(progress.used, currency)}</strong>
              </div>
              <div
                className="finance-stat"
                role="group"
                aria-label={progress.over ? '個人超支' : '個人剩餘'}
              >
                <p>{progress.over ? '個人超支' : '個人剩餘'}</p>
                <strong>
                  {progress.remaining === null
                    ? '未設定個人上限'
                    : formatMoney(
                        progress.remaining < 0n ? -progress.remaining : progress.remaining,
                        currency,
                      )}
                </strong>
              </div>
            </div>
          ) : (
            <p role="status">帳本尚未核對，暫不顯示使用額。</p>
          )}
          {progress && limit !== null && (
            <progress
              aria-label="個人預算使用比例"
              max={100}
              value={Math.min(100, progress.percentage ?? (progress.over ? 100 : 0))}
              style={{ width: '100%' }}
            />
          )}
          {!form && (
            <button
              className="button button-outlined"
              type="button"
              disabled={!writable}
              onClick={open}
            >
              設定個人預算
            </button>
          )}
          {form && (
            <form
              onSubmit={(event) => {
                event.preventDefault()
                void save()
              }}
            >
              <label className="form-field">
                個人預算上限
                <input
                  value={form.text}
                  inputMode="decimal"
                  maxLength={25}
                  disabled={busy || !canWrite}
                  onChange={(event) => setForm({ ...form, text: event.target.value })}
                />
              </label>
              <p>幣別 {currency}，留白可清除上限；0 表示零預算。</p>
              {stale && (
                <p role="alert" className="notice notice-error">
                  個人預算已有新版，請重新載入後核對。
                </p>
              )}
              <div className="trip-actions">
                <button
                  className="button button-primary"
                  type="submit"
                  disabled={!writable || stale || busy}
                >
                  儲存個人預算
                </button>
                {stale && (
                  <button className="button button-outlined" type="button" onClick={open}>
                    載入最新個人預算
                  </button>
                )}
                <button
                  className="button button-outlined"
                  type="button"
                  disabled={busy}
                  onClick={() => setForm(null)}
                >
                  取消個人預算設定
                </button>
              </div>
            </form>
          )}
        </>
      )}
      {error && (
        <p className="notice notice-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="notice notice-success" role="status">
          {notice}
        </p>
      )}
    </section>
  )
}
