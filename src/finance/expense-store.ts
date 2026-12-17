import {
  arrayRemove,
  arrayUnion,
  collection,
  documentId,
  doc,
  getDocFromServer,
  getDocsFromServer,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  startAfter,
  Timestamp,
} from 'firebase/firestore'
import type { DocumentData, Firestore } from 'firebase/firestore'
import { createExpenseRecord } from './expense'
import type { ExpenseRecord, ExpenseValues } from './expense'
import type { Currency } from './money'

export interface Expense extends ExpenseRecord {
  id: string
  createdBy: string
  revision: number
  createdAt: Timestamp
  updatedAt: Timestamp
}

function decodeExpense(id: string, data: DocumentData): Expense {
  if (
    typeof data.createdBy !== 'string' ||
    !Number.isSafeInteger(data.revision) ||
    data.revision < 1 ||
    !(data.createdAt instanceof Timestamp) ||
    !(data.updatedAt instanceof Timestamp)
  )
    throw new Error('支出資料格式有誤。')
  const members = Object.entries(data.memberNames).map(([uid, displayName]) => ({
    uid,
    displayName: displayName as string,
    status: 'active',
  }))
  return {
    ...createExpenseRecord(data as ExpenseValues, members, data.currency),
    id,
    createdBy: data.createdBy,
    revision: data.revision,
    createdAt: data.createdAt,
    updatedAt: data.updatedAt,
  }
}

export async function readExpense(db: Firestore, tripId: string, id: string) {
  const snapshot = await getDocFromServer(doc(db, 'trips', tripId, 'expenses', id))
  return snapshot.exists() ? decodeExpense(id, snapshot.data()) : null
}

export async function readExpenseBatch(db: Firestore, tripId: string, afterId: string | null) {
  const base = collection(db, 'trips', tripId, 'expenses')
  const constraints = [
    orderBy(documentId()),
    ...(afterId ? [startAfter(afterId)] : []),
    limit(100),
  ]
  const snapshot = await getDocsFromServer(query(base, ...constraints))
  return {
    records: snapshot.docs.map((entry) => decodeExpense(entry.id, entry.data())),
    next: snapshot.size === 100 ? snapshot.docs.at(-1)!.id : null,
  }
}

export function observeExpenses(
  db: Firestore,
  tripId: string,
  count: number,
  read: (records: Expense[], hasMore: boolean) => void,
  fail: () => void,
) {
  return onSnapshot(
    query(
      collection(db, 'trips', tripId, 'expenses'),
      orderBy('spentDay', 'desc'),
      orderBy(documentId(), 'desc'),
      limit(count + 1),
    ),
    { includeMetadataChanges: true },
    (snapshot) => {
      if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return
      try {
        read(
          snapshot.docs.slice(0, count).map((entry) => decodeExpense(entry.id, entry.data())),
          snapshot.size > count,
        )
      } catch {
        fail()
      }
    },
    fail,
  )
}

async function ensureParty(db: Firestore, tripId: string, ids: readonly string[]) {
  const ref = doc(db, 'trips', tripId, 'meta', 'financeRoster')
  const cached = (await getDocFromServer(ref)).data()
  for (const uid of new Set(ids)) {
    if (cached?.names?.[uid] && cached.activeIds.includes(uid)) continue
    await runTransaction(db, async (transaction) => {
      const [snapshot, index] = await Promise.all([
        transaction.get(doc(db, 'trips', tripId, 'tripMembers', uid)),
        transaction.get(ref),
      ])
      const member = snapshot.data()
      if (!member) throw new Error('找不到這位旅伴，請重新確認參與者。')
      const active = member.status === 'active'
      const previous = index.data()
      if (
        previous?.names?.[uid] === member.displayName &&
        previous?.activeIds.includes(uid) === active
      )
        return
      transaction.set(
        ref,
        {
          names: { [uid]: member.displayName },
          activeIds: active ? arrayUnion(uid) : arrayRemove(uid),
          sourceId: uid,
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      )
    })
  }
}

function sameExpense(left: ExpenseRecord, right: ExpenseRecord) {
  return (
    left.title === right.title &&
    left.amountMinor === right.amountMinor &&
    left.currency === right.currency &&
    left.category === right.category &&
    left.payerId === right.payerId &&
    left.spentDay === right.spentDay &&
    JSON.stringify(left.participantIds) === JSON.stringify(right.participantIds) &&
    Object.entries(right.memberNames).every(([uid, name]) => left.memberNames[uid] === name)
  )
}

export async function saveExpense(
  db: Firestore,
  tripId: string,
  uid: string,
  id: string,
  revision: number,
  value: ExpenseValues,
  currency: Currency,
) {
  await ensureParty(db, tripId, [value.payerId, ...value.participantIds])
  const root = doc(db, 'trips', tripId)
  const ref = doc(root, 'expenses', id)
  const settingsRef = doc(root, 'finance', 'settings')
  await runTransaction(db, async (transaction) => {
    const [saved, settingsSnap, rosterSnap, actorSnap] = await Promise.all([
      transaction.get(ref),
      transaction.get(settingsRef),
      transaction.get(doc(root, 'meta', 'financeRoster')),
      transaction.get(doc(root, 'tripMembers', uid)),
    ])
    const settings = settingsSnap.data(),
      roster = rosterSnap.data(),
      actor = actorSnap.data()
    if (!settings) throw new Error('請先由擁有者確認旅程幣別。')
    if (settings.currency !== currency) throw new Error('旅程幣別已有新版，請重新確認金額。')
    const previous = saved.exists() ? decodeExpense(id, saved.data()) : null
    if (
      actor?.status !== 'active' ||
      !['owner', 'editor'].includes(actor.role) ||
      (previous && previous.createdBy !== uid && actor.role !== 'owner')
    )
      throw new Error('目前無權新增或更正這筆支出。')
    const previousParty = new Set(previous ? [previous.payerId, ...previous.participantIds] : [])
    const members = Object.entries(roster?.names ?? {}).map(([memberId, name]) => ({
      uid: memberId,
      displayName: name as string,
      status:
        roster!.activeIds.includes(memberId) || previousParty.has(memberId) ? 'active' : 'left',
    }))
    const data = createExpenseRecord(value, members, currency)
    if (previous && sameExpense(previous, data)) return
    if ((previous?.revision ?? 0) !== revision)
      throw new Error('這筆支出已有新版，請重新讀取後核對。')
    const now = serverTimestamp()
    transaction.set(ref, {
      ...data,
      createdBy: previous?.createdBy ?? uid,
      createdAt: previous?.createdAt ?? now,
      updatedAt: now,
      revision: revision + 1,
    })
    transaction.update(settingsRef, {
      expenseCount: settings.expenseCount + (previous ? 0 : 1),
      revision: settings.revision + 1,
      lastExpenseId: id,
      updatedAt: now,
    })
  })
}
