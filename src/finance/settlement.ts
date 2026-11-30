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

export function summarizeExpenses(
  records: readonly ExpenseRecord[],
  currency: Currency,
  budgetMinor: number | null = null,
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
  const balances = [...members.values()].sort((left, right) =>
    left.uid < right.uid ? -1 : left.uid > right.uid ? 1 : 0,
  )
  for (const entry of balances) entry.balance = entry.paid - entry.owed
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
