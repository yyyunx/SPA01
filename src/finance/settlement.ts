import { expenseCategories } from './expense'
import type { ExpenseCategory, ExpenseRecord } from './expense'
import { splitExpense } from './money'
import type { Currency } from './money'

export interface MemberBalance {
  uid: string
  name: string
  paid: bigint
  owed: bigint
  balance: bigint
}
export interface SuggestedTransfer {
  from: string
  to: string
  amount: bigint
}
export interface SettlementPayment {
  id: string
  fromId: string
  toId: string
  amountMinor: number
  currency: Currency
  status: string
  reversesId: string | null
  memberNames: Record<string, string>
}

export function summarizeExpenses(
  records: readonly ExpenseRecord[],
  currency: Currency,
  budgetMinor: number | null = null,
  repayments: readonly SettlementPayment[] = [],
) {
  if (budgetMinor !== null && (!Number.isSafeInteger(budgetMinor) || budgetMinor < 0))
    throw new Error('總預算須為非負的最小單位整數。')
  const members = new Map<string, MemberBalance>()
  const categories = Object.fromEntries(
    Object.keys(expenseCategories).map((category) => [category, 0n]),
  ) as Record<ExpenseCategory, bigint>
  let total = 0n
  function member(uid: string, names: Record<string, string>) {
    const name = names[uid]
    if (typeof name !== 'string' || !name.trim()) throw new Error('支出缺少旅伴暱稱快照。')
    if (!members.has(uid)) members.set(uid, { uid, name, paid: 0n, owed: 0n, balance: 0n })
    return members.get(uid)!
  }
  for (const record of records) {
    if (record.currency !== currency || !Object.hasOwn(expenseCategories, record.category))
      throw new Error('帳本幣別或支出分類不一致。')
    const shares = splitExpense(record.amountMinor, record.participantIds)
    const amount = BigInt(record.amountMinor)
    total += amount
    categories[record.category] += amount
    member(record.payerId, record.memberNames).paid += amount
    for (const [uid, share] of Object.entries(shares))
      member(uid, record.memberNames).owed += BigInt(share)
  }
  const adjustments = new Map<string, bigint>(),
    seen = new Set<string>(),
    reversed = new Set<string>()
  const paymentMap = new Map(repayments.map((entry) => [entry.id, entry]))
  for (const payment of repayments) {
    if (seen.has(payment.id)) throw new Error('還款紀錄重複，請重新核對帳本。')
    seen.add(payment.id)
    if (
      !payment.id ||
      payment.fromId === payment.toId ||
      !payment.fromId ||
      !payment.toId ||
      payment.currency !== currency ||
      !Number.isSafeInteger(payment.amountMinor) ||
      payment.amountMinor <= 0 ||
      !['pending', 'confirmed', 'rejected', 'withdrawn', 'voided'].includes(payment.status)
    )
      throw new Error('還款金額或資料有誤。')
    if (payment.status !== 'confirmed') continue
    if (payment.reversesId !== null) {
      const original = paymentMap.get(payment.reversesId)
      if (
        !original ||
        original.reversesId !== null ||
        original.status !== 'confirmed' ||
        original.amountMinor !== payment.amountMinor ||
        original.fromId !== payment.toId ||
        original.toId !== payment.fromId ||
        reversed.has(original.id)
      )
        throw new Error('反向更正與原款項不一致。')
      reversed.add(original.id)
    }
    member(payment.fromId, payment.memberNames)
    member(payment.toId, payment.memberNames)
    adjustments.set(
      payment.fromId,
      (adjustments.get(payment.fromId) ?? 0n) + BigInt(payment.amountMinor),
    )
    adjustments.set(
      payment.toId,
      (adjustments.get(payment.toId) ?? 0n) - BigInt(payment.amountMinor),
    )
  }
  const balances = [...members.values()].sort((left, right) =>
    left.uid < right.uid ? -1 : left.uid > right.uid ? 1 : 0,
  )
  for (const entry of balances)
    entry.balance = entry.paid - entry.owed + (adjustments.get(entry.uid) ?? 0n)
  if (balances.reduce((sum, entry) => sum + entry.balance, 0n) !== 0n)
    throw new Error('帳務餘額不符合零和，請重新核對來源。')
  const debtors = balances
    .filter(({ balance }) => balance < 0n)
    .map(({ uid, balance }) => ({ uid, remaining: -balance }))
  const creditors = balances
    .filter(({ balance }) => balance > 0n)
    .map(({ uid, balance }) => ({ uid, remaining: balance }))
  const transfers: SuggestedTransfer[] = []
  let payer = 0,
    receiver = 0
  while (payer < debtors.length && receiver < creditors.length) {
    const from = debtors[payer],
      to = creditors[receiver]
    const amount = from.remaining < to.remaining ? from.remaining : to.remaining
    transfers.push({ from: from.uid, to: to.uid, amount })
    from.remaining -= amount
    to.remaining -= amount
    if (from.remaining === 0n) payer++
    if (to.remaining === 0n) receiver++
  }
  return {
    total,
    categories,
    members: balances,
    transfers,
    remaining: budgetMinor === null ? null : BigInt(budgetMinor) - total,
  }
}
