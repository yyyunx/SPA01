import { useState } from 'react'
import { createExpenseRecord, expenseCategories } from '../finance/expense'
import { ExpenseEditor } from '../finance/ExpenseEditor'
import type { ExpenseFormDraft } from '../finance/ExpenseEditor'
import { FinanceSummary } from '../finance/FinanceSummary'
import { formatMoney, parseMoney } from '../finance/money'
import { summarizeExpenses } from '../finance/settlement'
import { personalBudgetProgress } from '../finance/personal-budget'
import { demoDates } from './demo-trip'
import type { DemoTrip } from './demo-trip'
import '../finance/finance.css'

export function DemoFinance({
  trip,
  member,
  busy,
  commit,
}: {
  trip: DemoTrip
  member: string
  busy: boolean
  commit: (value: DemoTrip, expectedRevision?: number) => Promise<boolean>
}) {
  const [editing, setEditing] = useState<{ revision: number; draft: ExpenseFormDraft } | null>(
    null,
  )
  const summary = summarizeExpenses(trip.expenses, 'TWD', trip.budgetMinor, trip.repayments)
  const self = summary.members.find((m) => m.uid === member)!
  const personal = personalBudgetProgress(trip.personalBudgets[member], self.owed)
  const stale = editing !== null && editing.revision !== trip.revision
  let record: ReturnType<typeof createExpenseRecord> | null = null
  let invalid = ''
  if (editing) {
    try {
      const { draft } = editing
      const spentDay = Date.parse(draft.date + 'T00:00:00Z') / 86400000
      if (
        !Number.isInteger(spentDay) ||
        new Date(spentDay * 86400000).toISOString().slice(0, 10) !== draft.date
      )
        throw new Error('請輸入有效的消費日期。')
      record = createExpenseRecord(
        {
          title: draft.title,
          amountMinor: parseMoney(draft.amount, 'TWD'),
          category: draft.category,
          payerId: draft.payerId,
          participantIds: [...draft.participants],
          spentDay,
        },
        trip.members,
        'TWD',
      )
    } catch (reason) {
      invalid = reason instanceof Error ? reason.message : '請核對支出內容。'
    }
  }
  async function submit() {
    if (!record || !editing || stale || busy) return
    if (trip.expenses.some(({ id }) => id === editing.draft.id)) return
    if (
      await commit(
        { ...trip, expenses: [...trip.expenses, { ...record, id: editing.draft.id }] },
        editing.revision,
      )
    )
      setEditing(null)
  }
  return (
    <section aria-label="示範旅費分帳">
      <div className="demo-section-heading">
        <div>
          <p className="demo-eyebrow">旅費，也一起算清楚</p>
          <h2>虛構旅費分帳</h2>
          <p>單一幣別 TWD · 總預算 {formatMoney(trip.budgetMinor, 'TWD')}</p>
        </div>
        {!editing && (
          <button
            type="button"
            className="button button-primary"
            disabled={busy}
            onClick={() =>
              setEditing({
                revision: trip.revision,
                draft: {
                  id: crypto.randomUUID(),
                  original: null,
                  currency: 'TWD',
                  title: '',
                  amount: '',
                  category: 'food',
                  payerId: member,
                  participants: new Set(trip.members.map(({ uid }) => uid)),
                  date: new Date(demoDates[0] * 86400000).toISOString().slice(0, 10),
                },
              })
            }
          >
            新增虛構支出
          </button>
        )}
      </div>
      {editing && (
        <>
          <p className="notice" role="status">
            這筆虛構支出尚未儲存，不會計入下方摘要。
          </p>
          <ExpenseEditor
            fictional
            draft={editing.draft}
            members={trip.members}
            locked={busy}
            canSave={record !== null}
            stale={stale}
            currencyChanged={false}
            change={(draft) => setEditing({ ...editing, draft })}
            submit={() => void submit()}
            cancel={() => setEditing(null)}
            reload={() => setEditing(null)}
          />
          {invalid && editing.draft.amount && (
            <p className="notice notice-error" role="status">
              {invalid}
            </p>
          )}
        </>
      )}
      <section className="finance-dashboard" aria-label="旅費摘要">
        <h3>旅費摘要</h3>
        <p>以下為虛構消費的完整本機帳本；建議轉帳不代表實際付款。</p>
        <FinanceSummary
          summary={summary}
          currency="TWD"
          count={trip.expenses.length}
          viewerId={member}
          fictional
        />
        <section className="trip-form-panel" aria-label="示範個人預算">
          <h3>這位虛構旅伴的個人預算</h3>
          <p>
            預算 {formatMoney(trip.personalBudgets[member], 'TWD')} · 消費負擔{' '}
            {formatMoney(personal.used, 'TWD')} · {personal.over ? '超支' : '剩餘'}{' '}
            {formatMoney(
              personal.remaining! < 0n ? -personal.remaining! : personal.remaining!,
              'TWD',
            )}
          </p>
          <p>依原始消費負擔計算，還款不減少使用額。虛構資料不是帳號的私人預算。</p>
        </section>
        <section className="trip-form-panel" aria-label="虛構還款與結清">
          <h3>查看分帳及還款結果</h3>
          <p>切換上方虛構角色體驗；以下只是本機試算，不是實際收款確認或多人同步。</p>
          <p>
            {self.balance === 0n
              ? '目前結清'
              : self.balance < 0n
                ? '尚應付 ' + formatMoney(-self.balance, 'TWD')
                : '尚應收 ' + formatMoney(self.balance, 'TWD')}
          </p>
          <ul aria-label="虛構還款紀錄">
            {trip.repayments.map((payment) => (
              <li key={payment.id}>
                <p>
                  {payment.memberNames[payment.fromId]} → {payment.memberNames[payment.toId]} ·{' '}
                  {formatMoney(payment.amountMinor, 'TWD')} ·{' '}
                  {payment.status === 'confirmed' ? '已確認（虛構）' : '待確認（虛構）'}
                </p>
                {payment.status === 'pending' && payment.toId === member && (
                  <button
                    className="button button-outlined"
                    disabled={busy}
                    onClick={() =>
                      void commit({
                        ...trip,
                        repayments: trip.repayments.map((p) =>
                          p.id === payment.id ? { ...p, status: 'confirmed' } : p,
                        ),
                      })
                    }
                  >
                    以此虛構收款人確認（本機）
                  </button>
                )}
              </li>
            ))}
          </ul>
          {summary.transfers
            .filter((t) => t.from === member)
            .map((t) => (
              <button
                className="button button-outlined"
                key={t.to}
                disabled={
                  busy ||
                  trip.repayments.some(
                    (p) => p.status === 'pending' && p.fromId === t.from && p.toId === t.to,
                  )
                }
                onClick={() =>
                  void commit({
                    ...trip,
                    repayments: [
                      ...trip.repayments,
                      {
                        id: crypto.randomUUID(),
                        fromId: t.from,
                        toId: t.to,
                        amountMinor: Number(t.amount),
                        currency: 'TWD',
                        status: 'pending',
                        reversesId: null,
                        memberNames: {
                          [t.from]: trip.members.find((m) => m.uid === t.from)!.displayName,
                          [t.to]: trip.members.find((m) => m.uid === t.to)!.displayName,
                        },
                      },
                    ],
                  })
                }
              >
                登記剩餘虛構還款給{trip.members.find((m) => m.uid === t.to)!.displayName}
              </button>
            ))}
        </section>
      </section>
      <h3>虛構支出紀錄</h3>
      <ul className="expense-list">
        {trip.expenses.map((expense) => (
          <li className="expense-card" key={expense.id}>
            <div>
              <p>
                {expenseCategories[expense.category]} ·{' '}
                {new Date(expense.spentDay * 86400000).toISOString().slice(0, 10)}
              </p>
              <h4>{expense.title}</h4>
              <p>
                {expense.memberNames[expense.payerId]} 付款 · {expense.participantIds.length}{' '}
                位旅伴分攤
              </p>
            </div>
            <strong>{formatMoney(expense.amountMinor, 'TWD')}</strong>
          </li>
        ))}
      </ul>
    </section>
  )
}
