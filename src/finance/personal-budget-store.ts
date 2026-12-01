import {
  doc,
  getDocFromServer,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  Timestamp,
} from 'firebase/firestore'
import type { DocumentData, Firestore } from 'firebase/firestore'
import { currencies } from './money'
import type { Currency } from './money'

export interface PersonalBudget {
  currency: Currency
  amountMinor: number | null
  revision: number
}
function decode(data: DocumentData): PersonalBudget {
  if (
    !Object.hasOwn(currencies, data.currency) ||
    (data.amountMinor !== null &&
      (!Number.isSafeInteger(data.amountMinor) || data.amountMinor < 0)) ||
    !Number.isSafeInteger(data.revision) ||
    data.revision < 1 ||
    !(data.updatedAt instanceof Timestamp)
  )
    throw new Error('個人預算資料有誤。')
  return { currency: data.currency, amountMinor: data.amountMinor, revision: data.revision }
}
export async function readPersonalBudget(db: Firestore, tripId: string, uid: string) {
  const snapshot = await getDocFromServer(doc(db, 'trips', tripId, 'personalBudgets', uid))
  return snapshot.exists() ? decode(snapshot.data()) : null
}
export function observePersonalBudget(
  db: Firestore,
  tripId: string,
  uid: string,
  read: (value: PersonalBudget | null, fresh: boolean) => void,
  fail: () => void,
) {
  return onSnapshot(
    doc(db, 'trips', tripId, 'personalBudgets', uid),
    { includeMetadataChanges: true },
    (snapshot) => {
      if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites)
        return read(null, false)
      try {
        read(snapshot.exists() ? decode(snapshot.data()) : null, true)
      } catch {
        fail()
      }
    },
    fail,
  )
}
export async function savePersonalBudget(
  db: Firestore,
  tripId: string,
  uid: string,
  revision: number,
  currency: Currency,
  amountMinor: number | null,
) {
  if (
    !Number.isSafeInteger(revision) ||
    revision < 0 ||
    !Object.hasOwn(currencies, currency) ||
    (amountMinor !== null && (!Number.isSafeInteger(amountMinor) || amountMinor < 0))
  )
    throw new Error('請輸入有效的個人預算。')
  const root = doc(db, 'trips', tripId),
    reference = doc(root, 'personalBudgets', uid)
  await runTransaction(db, async (transaction) => {
    const finance = await transaction.get(doc(root, 'finance', 'settings'))
    const previous = await transaction.get(reference)
    if (finance.data()?.currency !== currency) throw new Error('旅程幣別已變更，請重新核對。')
    if ((previous.exists() ? decode(previous.data()).revision : 0) !== revision)
      throw new Error('個人預算已有新版，請重新讀取後核對。')
    transaction.set(reference, {
      currency,
      amountMinor,
      revision: revision + 1,
      updatedAt: serverTimestamp(),
    })
  })
}
