import type { Firestore } from 'firebase/firestore'
import { readFinanceSettings } from './finance-store'
import type { FinanceSettings } from './finance-store'
import { readExpenseBatch } from './expense-store'
import type { Expense } from './expense-store'

export interface Ledger {
  settings: FinanceSettings
  expenses: Expense[]
}

export async function readLedger(db: Firestore, tripId: string): Promise<Ledger> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const before = await readFinanceSettings(db, tripId)
    if (!before) throw new Error('請先由擁有者設定旅程幣別。')
    const expenses: Expense[] = []
    let cursor: string | null = null
    while (expenses.length < before.expenseCount) {
      const page = await readExpenseBatch(db, tripId, cursor)
      expenses.push(...page.records)
      if (!page.next) break
      cursor = page.next
    }
    const after = await readFinanceSettings(db, tripId)
    if (
      after &&
      before.revision === after.revision &&
      before.expenseCount === after.expenseCount &&
      before.currency === after.currency &&
      before.budgetMinor === after.budgetMinor &&
      expenses.length === after.expenseCount &&
      new Set(expenses.map(({ id }) => id)).size === expenses.length
    )
      return { settings: after, expenses }
  }
  throw new Error('目前無法取得版本一致的完整帳本，請重新讀取。')
}
