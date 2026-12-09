import { useEffect, useRef } from 'react'
import { memberLabel } from '../trips/member-label'
import type { TripMember } from '../trips/member-store'
import { expenseCategories } from './expense'
import type { ExpenseCategory } from './expense'
import type { Expense } from './expense-store'
import { formatMoney, parseMoney, splitExpense } from './money'
import type { Currency } from './money'

export interface ExpenseFormDraft {
  id: string
  original: Expense | null
  currency: Currency
  title: string
  amount: string
  category: ExpenseCategory
  payerId: string
  participants: Set<string>
  date: string
}

export function ExpenseEditor({
  draft,
  tripId,
  members,
  locked,
  canSave,
  stale,
  currencyChanged,
  change,
  submit,
  cancel,
  reload,
  fictional = false,
}: {
  draft: ExpenseFormDraft
  tripId?: string
  members: readonly Pick<TripMember, 'uid' | 'displayName'>[]
  locked: boolean
  canSave: boolean
  stale: boolean
  currencyChanged: boolean
  change: (value: ExpenseFormDraft) => void
  submit: () => void
  cancel: () => void
  reload: () => void
  fictional?: boolean
}) {
  const heading = useRef<HTMLHeadingElement | null>(null)
  useEffect(() => {
    heading.current?.focus()
  }, [draft.id])
  const active = new Set(members.map(({ uid }) => uid))
  const names = new Map(
    members.map(
      ({ uid, displayName }) =>
        [uid, tripId ? memberLabel(tripId, uid, displayName) : displayName] as const,
    ),
  )
  for (const [id, name] of Object.entries(draft.original?.memberNames ?? {}))
    if (!names.has(id))
      names.set(id, (tripId ? memberLabel(tripId, id, name) : name) + '（已離團）')
  let shares: Record<string, number> | null = null
  try {
    shares = splitExpense(parseMoney(draft.amount, draft.currency), [...draft.participants])
  } catch {
    /* 未完整輸入時保留原草稿。 */
  }
  return (
    <form
      className="trip-form-panel finance-form"
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      <h3 tabIndex={-1} ref={heading}>
        {draft.original ? '更正這筆支出' : fictional ? '記下一筆虛構支出' : '記下一筆實際支出'}
      </h3>
      <fieldset disabled={locked}>
        <label className="form-field">
          支出名稱
          <input
            type="text"
            maxLength={100}
            value={draft.title}
            onChange={(e) => change({ ...draft, title: e.target.value })}
          />
        </label>
        <label className="form-field">
          支出金額
          <input
            aria-label="支出金額"
            type="text"
            inputMode="decimal"
            value={draft.amount}
            onChange={(e) => change({ ...draft, amount: e.target.value })}
          />
          <span>{draft.currency}，依最小貨幣單位精確計算。</span>
        </label>
        <label className="form-field">
          支出分類
          <select
            aria-label="支出分類"
            value={draft.category}
            onChange={(e) => change({ ...draft, category: e.target.value as ExpenseCategory })}
          >
            {Object.entries(expenseCategories).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label className="form-field">
          消費日期
          <input
            type="date"
            value={draft.date}
            onChange={(e) => change({ ...draft, date: e.target.value })}
          />
        </label>
        <label className="form-field">
          付款人
          <select
            aria-label="付款人"
            value={draft.payerId}
            onChange={(e) => change({ ...draft, payerId: e.target.value })}
          >
            {[...names]
              .filter(([id]) => active.has(id) || id === draft.original?.payerId)
              .map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
          </select>
        </label>
      </fieldset>
      <fieldset className="expense-participants" disabled={locked}>
        <legend>參與分攤的旅伴</legend>
        <p>付款人可只代墊，不必參與這筆消費。</p>
        {[...names]
          .filter(([id]) => active.has(id) || draft.original?.participantIds.includes(id))
          .map(([id, name]) => (
            <label className="expense-checkbox" key={id}>
              <input
                type="checkbox"
                checked={draft.participants.has(id)}
                onChange={(e) => {
                  const next = new Set(draft.participants)
                  if (e.target.checked) next.add(id)
                  else next.delete(id)
                  change({ ...draft, participants: next })
                }}
              />
              {name}
            </label>
          ))}
      </fieldset>
      {shares && (
        <div className="expense-preview">
          <h4>分攤預覽</h4>
          <ul aria-label="分攤預覽">
            {Object.entries(shares).map(([id, amount]) => (
              <li key={id}>
                {names.get(id)}
                <strong>{formatMoney(amount, draft.currency)}</strong>
              </li>
            ))}
          </ul>
          {!draft.participants.has(draft.payerId) && <p>付款人僅代墊，未參與分攤。</p>}
        </div>
      )}
      {(stale || currencyChanged) && (
        <div className="notice notice-error">
          <p role="alert">
            {stale
              ? '這筆支出已有新版，目前草稿未儲存。'
              : '旅程幣別已有新版，請核對金額後重新建立。'}
          </p>
          {stale && (
            <button type="button" className="text-button" disabled={locked} onClick={reload}>
              載入最新支出
            </button>
          )}
        </div>
      )}
      <div className="trip-actions">
        <button
          className="button button-primary"
          type="submit"
          disabled={!canSave || locked || stale || currencyChanged}
        >
          {fictional ? '儲存虛構支出' : '儲存支出'}
        </button>
        <button
          type="button"
          className="button button-outlined"
          disabled={locked}
          onClick={cancel}
        >
          取消支出草稿
        </button>
      </div>
    </form>
  )
}
