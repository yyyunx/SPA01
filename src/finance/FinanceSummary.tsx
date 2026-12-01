import { ArrowRight, TriangleAlert } from 'lucide-react'
import { expenseCategories } from './expense'
import type { ExpenseCategory } from './expense'
import { formatMoney } from './money'
import type { Currency } from './money'
import type { summarizeExpenses } from './settlement'

export function FinanceSummary({
  summary,
  currency,
  count,
  viewerId,
  fictional = false,
  onShare,
}: {
  summary: ReturnType<typeof summarizeExpenses>
  currency: Currency
  count: number
  viewerId: string
  fictional?: boolean
  onShare?: (from: string, to: string) => void
}) {
  const names = new Map(summary.members.map(({ uid, name }) => [uid, name]))
  return (
    <>
      <div className="finance-stats">
        <div role="group" aria-label="支出合計" className="finance-stat">
          <p>支出合計</p>
          <strong>{formatMoney(summary.total, currency)}</strong>
          <span>
            {count} 筆{fictional ? '虛構消費' : '實際消費'}
          </span>
        </div>
        <div
          role="group"
          aria-label={
            summary.remaining !== null && summary.remaining < 0n ? '超出預算' : '預算剩餘'
          }
          className="finance-stat"
          data-over={summary.remaining !== null && summary.remaining < 0n}
        >
          <p>{summary.remaining !== null && summary.remaining < 0n ? '超出預算' : '預算剩餘'}</p>
          <strong>
            {summary.remaining === null
              ? '未設定上限'
              : formatMoney(
                  summary.remaining < 0n ? -summary.remaining : summary.remaining,
                  currency,
                )}
          </strong>
          <span>
            {summary.remaining === null
              ? '可由擁有者設定旅程總預算。'
              : '依旅程總預算與已登記支出計算。'}
          </span>
        </div>
      </div>
      {summary.remaining !== null && summary.remaining < 0n && (
        <p className="notice notice-error">
          <TriangleAlert size={18} aria-hidden="true" /> 已登記支出已超過旅程總預算。
        </p>
      )}
      {count === 0 ? (
        <p className="notice">尚無支出，總預算尚未使用。</p>
      ) : (
        <>
          <div className="finance-analysis">
            <div className="finance-chart">
              <h4>費用花在哪裡</h4>
              <ul aria-label="分類支出" className="finance-category-list">
                {Object.entries(summary.categories)
                  .filter(([, amount]) => amount > 0n)
                  .map(([id, amount]) => {
                    const percentage = Number((amount * 10000n) / summary.total) / 100
                    return (
                      <li key={id} data-category={id}>
                        <div>
                          <span>{expenseCategories[id as ExpenseCategory]}</span>
                          <strong>{formatMoney(amount, currency)}</strong>
                          <span>約 {percentage}%</span>
                        </div>
                        <div className="finance-category-track" aria-hidden="true">
                          <span style={{ width: percentage + '%' }} />
                        </div>
                      </li>
                    )
                  })}
              </ul>
            </div>
            <div className="finance-transfers">
              <h4>建議如何補給</h4>
              <p>依目前淨額配對，款項由旅伴自行處理。</p>
              {summary.transfers.length === 0 ? (
                <p>目前沒有需要補給的旅伴。</p>
              ) : (
                <ul className="finance-transfer-list" aria-label="建議轉帳">
                  {summary.transfers.map(({ from, to, amount }) => (
                    <li key={JSON.stringify([from, to])}>
                      <span>
                        {names.get(from)} → {names.get(to)}
                      </span>
                      <strong>{formatMoney(amount, currency)}</strong>
                      <ArrowRight size={18} aria-hidden="true" />
                      {onShare && [from, to].includes(viewerId) && (
                        <button
                          type="button"
                          className="text-button"
                          onClick={() => onShare(from, to)}
                        >
                          分享這筆建議
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
          <div className="finance-balances">
            <h4>每位旅伴的帳務</h4>
            <p className="finance-table-hint">表格可左右滑動，檢查已付與應分攤金額。</p>
            <div
              className="finance-table-scroll"
              tabIndex={0}
              role="region"
              aria-label="旅伴帳務表"
            >
              <table>
                <thead>
                  <tr>
                    <th scope="col">旅伴</th>
                    <th scope="col">已付支出</th>
                    <th scope="col">應分攤</th>
                    <th scope="col">淨額</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.members.map(({ uid, name, paid, owed, balance }) => (
                    <tr key={uid}>
                      <th scope="row">
                        {name}
                        {uid === viewerId && <span className="finance-you">你</span>}
                      </th>
                      <td>{formatMoney(paid, currency)}</td>
                      <td>{formatMoney(owed, currency)}</td>
                      <td>
                        {balance > 0n ? '應收 ' : balance < 0n ? '應付 ' : '已平衡 '}
                        {formatMoney(balance < 0n ? -balance : balance, currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p>所有旅伴的正負淨額合計為零。</p>
          </div>
        </>
      )}
    </>
  )
}
