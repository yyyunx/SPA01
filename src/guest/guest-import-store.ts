import {
  collection,
  doc,
  getDocFromServer,
  getDocsFromServer,
  limit,
  query,
  startAfter,
  where,
  runTransaction,
  serverTimestamp,
} from 'firebase/firestore'
import type { DocumentData, Firestore, QueryDocumentSnapshot } from 'firebase/firestore'
import type { User } from 'firebase/auth'
import { readGuestImportPlan } from './guest-import'
import type { GuestImportPlan } from './guest-import'
import { encodePlace } from '../places/place-store'
import { encodeItem } from '../scheduling/day-store'
import { readMemberSummary } from '../account/profile-store'

export interface GuestImportState {
  tripId: string
  ownerId: string
  sourceId: string
  sourceRevision: number
  status: 'pending' | 'complete'
  nextPlace: number
  nextDay: number
  plan: GuestImportPlan
}

export interface PendingGuestImportPage {
  rows: { sourceId: string; tripId: string; name: string }[]
  cursor: QueryDocumentSnapshot<DocumentData> | null
  hasMore: boolean
}

export async function listPendingGuestImports(
  db: Firestore,
  uid: string,
  after: QueryDocumentSnapshot<DocumentData> | null = null,
): Promise<PendingGuestImportPage> {
  const snapshot = await getDocsFromServer(
    query(
      collection(db, 'profiles', uid, 'guestImports'),
      where('status', '==', 'pending'),
      ...(after ? [startAfter(after)] : []),
      limit(21),
    ),
  )
  const visible = snapshot.docs.slice(0, 20)
  return {
    rows: visible.map((entry) => {
      const data = entry.data()
      if (typeof data.tripId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/u.test(data.tripId))
        throw new Error('未完成匯入清單無法辨識，來源仍保留。')
      return {
        sourceId: entry.id,
        tripId: data.tripId,
        name: typeof data.name === 'string' ? data.name : '先前保存的旅程',
      }
    }),
    cursor: visible.at(-1) ?? null,
    hasMore: snapshot.docs.length > 20,
  }
}

function indexReference(db: Firestore, uid: string, sourceId: string) {
  return doc(db, 'profiles', uid, 'guestImports', sourceId)
}

export async function readGuestImport(
  db: Firestore,
  uid: string,
  sourceId: string,
): Promise<GuestImportState | null> {
  const index = await getDocFromServer(indexReference(db, uid, sourceId))
  if (!index.exists()) return null
  const tripId = index.data().tripId
  if (typeof tripId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/u.test(tripId))
    throw new Error('匯入對應格式有誤，本機來源仍保留。')
  const record = await getDocFromServer(doc(db, 'guestImports', tripId))
  const data = record.data()
  if (
    !data ||
    data.ownerId !== uid ||
    data.sourceId !== sourceId ||
    (data.status !== 'pending' && data.status !== 'complete') ||
    !Number.isSafeInteger(data.nextPlace) ||
    !Number.isSafeInteger(data.nextDay)
  )
    throw new Error('匯入進度無法辨識，本機來源仍保留。')
  const plan = readGuestImportPlan(JSON.parse(data.snapshot))
  if (
    plan.sourceId !== sourceId ||
    plan.sourceRevision !== data.sourceRevision ||
    JSON.stringify(plan.places.map(({ id }) => id)) !== JSON.stringify(data.placeIds) ||
    JSON.stringify(plan.days.map(({ day }) => day)) !== JSON.stringify(data.days) ||
    data.nextPlace < 0 ||
    data.nextPlace > plan.places.length ||
    data.nextDay < 0 ||
    data.nextDay > plan.days.length
  )
    throw new Error('匯入快照與進度不一致，本機來源仍保留。')
  return {
    tripId,
    ownerId: uid,
    sourceId,
    sourceRevision: data.sourceRevision,
    status: data.status,
    nextPlace: data.nextPlace,
    nextDay: data.nextDay,
    plan,
  }
}

export async function beginGuestImport(
  db: Firestore,
  user: Pick<User, 'uid'>,
  value: GuestImportPlan,
) {
  const plan = readGuestImportPlan(value)
  const snapshot = JSON.stringify(plan)
  if (new TextEncoder().encode(snapshot).byteLength > 700000)
    throw new Error('本機行程內容超過單次匯入容量，來源仍保留，請先減少內容。')
  const indexRef = indexReference(db, user.uid, plan.sourceId)
  const proposedId = doc(collection(db, 'trips')).id
  try {
    await runTransaction(db, async (transaction) => {
      const existing = await transaction.get(indexRef)
      if (existing.exists()) return
      const now = serverTimestamp()
      transaction.set(doc(db, 'guestImports', proposedId), {
        ownerId: user.uid,
        sourceId: plan.sourceId,
        sourceRevision: plan.sourceRevision,
        settings: plan.settings,
        snapshot,
        placeIds: plan.places.map(({ id }) => id),
        days: plan.days.map(({ day }) => day),
        nextPlace: 0,
        nextDay: 0,
        status: 'pending',
        createdAt: now,
        updatedAt: now,
      })
      transaction.set(indexRef, {
        tripId: proposedId,
        name: plan.settings.name,
        status: 'pending',
        createdAt: now,
        updatedAt: now,
      })
    })
  } catch (reason) {
    const recovered = await readGuestImport(db, user.uid, plan.sourceId).catch(() => null)
    if (recovered) return recovered
    throw reason
  }
  const state = await readGuestImport(db, user.uid, plan.sourceId)
  if (!state) throw new Error('尚未確認伺服器已保存匯入進度，本機來源仍保留。')
  return state
}

export async function stageNextGuestImport(
  db: Firestore,
  user: Pick<User, 'uid'>,
  expected: GuestImportState,
) {
  if (expected.ownerId !== user.uid)
    throw new Error('目前帳號與匯入確認的帳號不同，本機資料仍保留。')
  const record = doc(db, 'guestImports', expected.tripId)
  try {
    await runTransaction(db, async (transaction) => {
      const saved = await transaction.get(record)
      const data = saved.data()
      if (!data || data.ownerId !== user.uid || data.sourceId !== expected.sourceId)
        throw new Error('匯入歸屬無法確認，本機資料仍保留。')
      if (
        data.status === 'complete' ||
        data.nextPlace > expected.nextPlace ||
        data.nextDay > expected.nextDay
      )
        return
      if (data.nextPlace !== expected.nextPlace || data.nextDay !== expected.nextDay)
        throw new Error('匯入進度已有變動，請重新讀取。')
      const plan = readGuestImportPlan(JSON.parse(data.snapshot))
      if (data.nextPlace < plan.places.length) {
        const place = plan.places[data.nextPlace]
        const now = serverTimestamp()
        const root = doc(db, 'trips', expected.tripId)
        transaction.set(doc(root, 'places', place.id), {
          ...encodePlace(place.value),
          mustVisit: place.mustVisit,
          createdBy: user.uid,
          createdAt: now,
          updatedAt: now,
        })
        transaction.set(doc(root, 'meta', 'placeCapacity'), {
          count: data.nextPlace + 1,
          placeId: place.id,
          delta: 1,
          updatedAt: now,
        })
        transaction.update(record, { nextPlace: data.nextPlace + 1, updatedAt: now })
      } else if (data.nextDay < plan.days.length) {
        const entry = plan.days[data.nextDay]
        const { items, ...config } = entry.draft
        const now = serverTimestamp()
        transaction.set(doc(db, 'trips', expected.tripId, 'days', String(entry.day)), {
          day: entry.day,
          timeZone: entry.timeZone,
          revision: 1,
          config,
          visits: Object.fromEntries(
            items
              .filter((item) => item.kind === 'visit' && !item.completed)
              .map((item) => [item.id, encodeItem(item)]),
          ),
          fixed: Object.fromEntries(
            items
              .filter((item) => item.kind === 'fixed' && !item.completed)
              .map((item) => [item.id, encodeItem(item)]),
          ),
          completed: Object.fromEntries(
            items.filter((item) => item.completed).map((item) => [item.id, encodeItem(item)]),
          ),
          order: items.map(({ id }) => id),
          updatedAt: now,
        })
        transaction.update(record, { nextDay: data.nextDay + 1, updatedAt: now })
      }
    })
  } catch (reason) {
    const recovered = await readGuestImport(db, user.uid, expected.sourceId).catch(() => null)
    if (
      recovered &&
      recovered.tripId === expected.tripId &&
      (recovered.status === 'complete' ||
        recovered.nextPlace > expected.nextPlace ||
        recovered.nextDay > expected.nextDay)
    )
      return recovered
    throw reason
  }

  const state = await readGuestImport(db, user.uid, expected.sourceId)
  if (!state) throw new Error('尚未確認匯入進度，來源仍保留。')
  return state
}

export async function finishGuestImport(
  db: Firestore,
  user: Pick<User, 'uid' | 'email'>,
  expected: GuestImportState,
) {
  if (expected.ownerId !== user.uid)
    throw new Error('目前帳號與匯入確認的帳號不同，本機資料仍保留。')
  const summary = await readMemberSummary(db, user, '旅程擁有者')
  const record = doc(db, 'guestImports', expected.tripId)
  const index = indexReference(db, user.uid, expected.sourceId)
  try {
    await runTransaction(db, async (transaction) => {
      const [saved, mapping] = await Promise.all([
        transaction.get(record),
        transaction.get(index),
      ])
      const data = saved.data()
      if (
        !data ||
        data.ownerId !== user.uid ||
        data.sourceId !== expected.sourceId ||
        mapping.data()?.tripId !== expected.tripId
      )
        throw new Error('匯入歸屬無法確認，本機資料仍保留。')
      if (data.status === 'complete') return
      const plan = readGuestImportPlan(JSON.parse(data.snapshot))
      if (data.nextPlace !== plan.places.length || data.nextDay !== plan.days.length)
        throw new Error('匯入內容尚未完整，本機資料仍保留，請繼續匯入。')
      const now = serverTimestamp()
      const root = doc(db, 'trips', expected.tripId)
      transaction.set(root, {
        ...plan.settings,
        ownerId: user.uid,
        status: 'active',
        createdAt: now,
        updatedAt: now,
      })
      transaction.set(doc(root, 'tripMembers', user.uid), {
        uid: user.uid,
        role: 'owner',
        status: 'active',
        ...summary,
        joinedAt: now,
      })
      transaction.set(doc(root, 'meta', 'scheduleInputs'), { revision: 0, updatedAt: now })
      transaction.update(record, { status: 'complete', updatedAt: now })
      transaction.update(index, { status: 'complete', updatedAt: now })
    })
  } catch (reason) {
    const recovered = await readGuestImport(db, user.uid, expected.sourceId).catch(() => null)
    if (recovered && recovered.tripId === expected.tripId && recovered.status === 'complete')
      return recovered
    throw reason
  }

  const state = await readGuestImport(db, user.uid, expected.sourceId)
  if (!state || state.status !== 'complete') throw new Error('尚未確認匯入完成，本機資料仍保留。')
  return state
}
