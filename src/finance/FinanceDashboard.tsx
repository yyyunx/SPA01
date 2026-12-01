import { useEffect, useState } from 'react'
import { ChartNoAxesCombined, RefreshCw } from 'lucide-react'
import { getTripFirestore } from '../lib/firestore'
import { observeRepaymentRevision, readSettlementLedger } from './repayment-store'
import type { Repayment } from './repayment-store'
import { RepaymentPanel } from './RepaymentPanel'
import type { Ledger } from './ledger-store'
import { summarizeExpenses } from './settlement'
import type { FinanceSettings } from './finance-store'
import { FinanceSummary } from './FinanceSummary'
import { PersonalBudgetPanel } from './PersonalBudgetPanel'
import { TransferSharePanel } from '../sharing/TransferSharePanel'

type Summary = ReturnType<typeof summarizeExpenses>
type Reading =
  | { key: string; status: 'error' }
  | { key: string; status: 'ready'; ledger: Ledger; summary: Summary; repayments: Repayment[] }

export function FinanceDashboard({
  tripId,
  viewerId,
  settings,
  canWrite,
}: {
  tripId: string
  viewerId: string
  settings: FinanceSettings
  canWrite: boolean
}) {
  const db = getTripFirestore()
  const [reading, setReading] = useState<Reading | null>(null)
  const [retry, setRetry] = useState(0)
  const [share, setShare] = useState<{ from: string; to: string } | null>(null)
  const [repaymentRevision, setRepaymentRevision] = useState<number | null>(null)
  useEffect(
    () =>
      observeRepaymentRevision(db, tripId, setRepaymentRevision, () =>
        setRepaymentRevision(null),
      ),
    [db, tripId, retry],
  )
  const key = tripId + ':' + settings.revision + ':' + repaymentRevision + ':' + retry
  useEffect(() => {
    let current = true
    void readSettlementLedger(db, tripId)
      .then(({ ledger, repayments }) => {
        const summary = summarizeExpenses(
          ledger.expenses,
          ledger.settings.currency,
          ledger.settings.budgetMinor,
          repayments.records,
        )
        if (current)
          setReading({ key, status: 'ready', ledger, summary, repayments: repayments.records })
      })
      .catch(() => {
        if (current) setReading({ key, status: 'error' })
      })
    return () => {
      current = false
    }
  }, [db, tripId, key])
  const value = reading?.key === key ? reading : null
  const ready = value?.status === 'ready' ? value : null
  const summary = ready?.summary
  const currency = ready?.ledger.settings.currency ?? settings.currency
  return (
    <section className="finance-dashboard" aria-label="旅費摘要">
      <header className="expense-heading">
        <div>
          <h3>
            <ChartNoAxesCombined size={21} aria-hidden="true" />
            旅費摘要
          </h3>
          <p>根據完整已儲存帳本計算，建議轉帳不等於實際付款。</p>
        </div>
        <button
          className="text-button"
          type="button"
          disabled={!value}
          onClick={() => setRetry((n) => n + 1)}
        >
          <RefreshCw size={16} aria-hidden="true" />
          重新讀取摘要
        </button>
      </header>
      {!value && (
        <p role="status" className="notice">
          正在核對完整帳本與版本…
        </p>
      )}
      {value?.status === 'error' && (
        <p role="alert" className="notice notice-error">
          暫時無法核對完整帳本，請確認連線與權限後重新讀取。摘要尚未更新。
        </p>
      )}
      {summary && (
        <FinanceSummary
          summary={summary}
          currency={currency}
          count={ready.ledger.expenses.length}
          viewerId={viewerId}
          onShare={(from, to) => setShare({ from, to })}
        />
      )}
      {share && (
        <TransferSharePanel
          key={`share:${share.from}:${share.to}`}
          tripId={tripId}
          uid={viewerId}
          from={share.from}
          to={share.to}
          onClose={() => setShare(null)}
        />
      )}
      <PersonalBudgetPanel
        key={`budget:${tripId}:${viewerId}:${currency}`}
        tripId={tripId}
        uid={viewerId}
        currency={currency}
        owed={summary ? (summary.members.find(({ uid }) => uid === viewerId)?.owed ?? 0n) : null}
        canWrite={canWrite}
      />
      <RepaymentPanel
        key={`repayment:${tripId}:${viewerId}:${currency}`}
        tripId={tripId}
        uid={viewerId}
        currency={currency}
        records={ready?.repayments ?? null}
        balance={
          summary ? (summary.members.find((m) => m.uid === viewerId)?.balance ?? 0n) : null
        }
        canWrite={canWrite && repaymentRevision !== null}
      />
    </section>
  )
}
