import { currencies, splitExpense } from './money'
import type { Currency } from './money'

export const expenseCategories = {
  food: '餐飲',
  transport: '交通',
  stay: '住宿',
  activity: '活動',
  shopping: '購物',
  other: '其他',
} as const
export type ExpenseCategory = keyof typeof expenseCategories
export interface ExpenseValues {
  title: string
  amountMinor: number
  category: ExpenseCategory
  payerId: string
  participantIds: readonly string[]
  spentDay: number
}
export interface ExpenseMember {
  uid: string
  displayName: string
  status: string
}
export interface ExpenseRecord extends ExpenseValues {
  currency: Currency
  participantIds: string[]
  memberNames: Record<string, string>
}

export function createExpenseRecord(
  value: ExpenseValues,
  members: readonly ExpenseMember[],
  currency: Currency,
): ExpenseRecord {
  const title = value.title.trim()
  if (!title || title.length > 100 || /\p{Cc}/u.test(title))
    throw new Error('支出名稱須為 1 至 100 字且不含控制字元。')
  if (!Object.hasOwn(expenseCategories, value.category) || !Object.hasOwn(currencies, currency))
    throw new Error('請確認支出分類與旅程幣別。')
  if (
    !Number.isSafeInteger(value.spentDay) ||
    value.spentDay < -719162 ||
    value.spentDay > 2932896
  )
    throw new Error('請確認消費日期。')
  splitExpense(value.amountMinor, value.participantIds)
  const roster = new Map(members.map((member) => [member.uid, member]))
  const party = [...new Set([value.payerId, ...value.participantIds])]
  for (const uid of party)
    if (roster.get(uid)?.status !== 'active') throw new Error('付款人及參與者須為有效旅伴。')
  return {
    title,
    amountMinor: value.amountMinor,
    category: value.category,
    currency,
    payerId: value.payerId,
    participantIds: [...value.participantIds].sort(),
    spentDay: value.spentDay,
    memberNames: Object.fromEntries(party.map((uid) => [uid, roster.get(uid)!.displayName])),
  }
}
