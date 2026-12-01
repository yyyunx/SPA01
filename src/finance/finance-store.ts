import {
  doc,
  getDocFromServer,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  Timestamp,
} from 'firebase/firestore'
import type { DocumentData, Firestore } from 'firebase/firestore'
import { currencies, maxMinorAmount } from './money'
import type { Currency } from './money'

export interface FinanceSettings {
  currency: Currency
  budgetMinor: number | null
  revision: number
  expenseCount: number
  updatedAt: Timestamp
}

function decodeSettings(data: DocumentData): FinanceSettings {
  if (
    !Object.hasOwn(currencies, data.currency) ||
    (data.budgetMinor !== null &&
      (!Number.isSafeInteger(data.budgetMinor) || data.budgetMinor < 0)) ||
    !Number.isSafeInteger(data.revision) ||
    data.revision < 1 ||
    !Number.isSafeInteger(data.expenseCount) ||
    data.expenseCount < 0 ||
    !(data.updatedAt instanceof Timestamp)
  )
    throw new Error('財務設定資料格式有誤。')
  return {
    currency: data.currency,
    budgetMinor: data.budgetMinor,
    revision: data.revision,
    expenseCount: data.expenseCount,
    updatedAt: data.updatedAt,
  }
}

export async function readFinanceSettings(db: Firestore, tripId: string) {
  const snapshot = await getDocFromServer(doc(db, 'trips', tripId, 'finance', 'settings'))
  return snapshot.exists() ? decodeSettings(snapshot.data()) : null
}

export function observeFinanceSettings(
  db: Firestore,
  tripId: string,
  read: (value: FinanceSettings | null, fresh: boolean) => void,
  fail: () => void,
) {
  return onSnapshot(
    doc(db, 'trips', tripId, 'finance', 'settings'),
    { includeMetadataChanges: true },
    (snapshot) => {
      if (snapshot.metadata.hasPendingWrites) return
      try {
        read(
          snapshot.exists() ? decodeSettings(snapshot.data()) : null,
          !snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites,
        )
      } catch {
        fail()
      }
    },
    fail,
  )
}

export async function saveFinanceSettings(
  db: Firestore,
  tripId: string,
  revision: number,
  value: Pick<FinanceSettings, 'currency' | 'budgetMinor'>,
) {
  if (
    !Object.hasOwn(currencies, value.currency) ||
    (value.budgetMinor !== null &&
      (!Number.isSafeInteger(value.budgetMinor) ||
        value.budgetMinor < 0 ||
        value.budgetMinor > maxMinorAmount))
  )
    throw new Error('請確認幣別與最小單位整數預算。')
  const ref = doc(db, 'trips', tripId, 'finance', 'settings')
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(ref)
    const current = snapshot.exists() ? decodeSettings(snapshot.data()) : null
    if ((current?.revision ?? 0) !== revision)
      throw new Error('財務設定已有新版，請重新讀取後核對。')
    if (current?.expenseCount && current.currency !== value.currency)
      throw new Error('已有支出，不能更改旅程幣別。')
    if (
      current &&
      current.currency !== value.currency &&
      (await transaction.get(doc(db, 'trips', tripId, 'finance', 'repaymentState'))).data()
        ?.count > 0
    )
      throw new Error('已有還款，不能更改旅程幣別。')
    transaction.set(ref, {
      ...value,
      expenseCount: current?.expenseCount ?? 0,
      revision: revision + 1,
      updatedAt: serverTimestamp(),
    })
  })
}
