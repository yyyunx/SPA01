import { doc, getDocFromServer } from 'firebase/firestore'
import type { Firestore } from 'firebase/firestore'
import { readSettlementLedger } from '../finance/repayment-store'
import { summarizeExpenses } from '../finance/settlement'
import { formatMoney } from '../finance/money'

export interface TransferSharePreview {
  tripId: string
  uid: string
  from: string
  to: string
  expenseRevision: number
  repaymentRevision: number
  text: string
}
export async function readTransferShare(
  db: Firestore,
  tripId: string,
  uid: string,
  from: string,
  to: string,
): Promise<TransferSharePreview> {
  if (![from, to].includes(uid)) throw new Error('僅轉帳當事人可分享這筆建議。')
  const { ledger, repayments } = await readSettlementLedger(db, tripId)
  const member = (await getDocFromServer(doc(db, 'trips', tripId, 'tripMembers', uid))).data()
  if (member?.status !== 'active' || !['owner', 'editor'].includes(member.role))
    throw new Error('目前無權分享帳務。')
  const summary = summarizeExpenses(
    ledger.expenses,
    ledger.settings.currency,
    null,
    repayments.records,
  )
  const transfer = summary.transfers.find((t) => t.from === from && t.to === to)
  if (!transfer) throw new Error('這筆建議已變更或結清，請重新讀取摘要。')
  const name = (id: string) => summary.members.find((m) => m.uid === id)!.name
  return {
    tripId,
    uid,
    from,
    to,
    expenseRevision: ledger.settings.revision,
    repaymentRevision: repayments.revision,
    text: `TripSync 建議轉帳（非付款證明）\n${name(from)} → ${name(to)}\n${formatMoney(transfer.amount, ledger.settings.currency)}`,
  }
}
export async function confirmTransferShare(db: Firestore, preview: TransferSharePreview) {
  const actual = await readTransferShare(
    db,
    preview.tripId,
    preview.uid,
    preview.from,
    preview.to,
  )
  if (JSON.stringify(actual) !== JSON.stringify(preview))
    throw new Error('帳本或預覽內容已變更，請重新預覽。')
  return actual.text
}
