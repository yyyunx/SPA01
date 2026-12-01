import { FirebaseError } from 'firebase/app'
import type { User } from 'firebase/auth'
import {
  collection,
  collectionGroup,
  deleteField,
  doc,
  getDocFromServer,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  Timestamp,
  where,
} from 'firebase/firestore'
import type { DocumentData, Firestore } from 'firebase/firestore'
import { readMemberSummary } from '../account/profile-store'
import { decodeSavedDay } from '../scheduling/day-store'
import { itineraryFitsTimeZone } from '../scheduling/itinerary-timezone'
import type { TripValues } from './trip-calendar'

export interface Trip extends TripValues {
  id: string
  ownerId: string
  status: 'active' | 'archived'
  updatedAt: Timestamp
}

export class TripChangedError extends Error {}
export class TripCalendarLockedError extends Error {}

export function decodeTrip(id: string, data: DocumentData): Trip {
  const {
    ownerId,
    status,
    name,
    destination,
    startDay,
    endDay,
    timeZone,
    coverUrl,
    description,
    updatedAt,
  } = data
  if (
    typeof ownerId !== 'string' ||
    (status !== 'active' && status !== 'archived') ||
    typeof name !== 'string' ||
    typeof destination !== 'string' ||
    !Number.isInteger(startDay) ||
    !Number.isInteger(endDay) ||
    startDay < -719162 ||
    endDay > 2932896 ||
    endDay < startDay ||
    endDay - startDay >= 7 ||
    typeof timeZone !== 'string' ||
    typeof coverUrl !== 'string' ||
    typeof description !== 'string' ||
    !(updatedAt instanceof Timestamp)
  ) {
    throw new Error('旅程資料格式有誤。')
  }
  return {
    id,
    ownerId,
    status,
    name,
    destination,
    startDay,
    endDay,
    timeZone,
    coverUrl,
    description,
    updatedAt,
  }
}

export async function getTrip(db: Firestore, id: string): Promise<Trip | null> {
  const snapshot = await getDocFromServer(doc(db, 'trips', id))
  return snapshot.exists() ? decodeTrip(id, snapshot.data()) : null
}

export function observeTrip(
  db: Firestore,
  id: string,
  read: (trip: Trip | null, fresh: boolean) => void,
  fail: (error: unknown) => void,
) {
  return onSnapshot(
    doc(db, 'trips', id),
    { includeMetadataChanges: true },
    (snapshot) => {
      if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites)
        return read(null, false)
      try {
        read(snapshot.exists() ? decodeTrip(id, snapshot.data()) : null, true)
      } catch (error) {
        fail(error)
      }
    },
    fail,
  )
}

export function observeTripList(
  db: Firestore,
  uid: string,
  loading: () => void,
  read: (trips: Trip[]) => void,
  fail: () => void,
) {
  const memberships = query(
    collectionGroup(db, 'tripMembers'),
    where('uid', '==', uid),
    where('status', '==', 'active'),
  )
  const cards = new Map<string, { trip: Trip | null | undefined; stop: () => void }>()
  let failed = false

  function publish() {
    if (failed) return
    const trips = [...cards.values()].map((card) => card.trip)
    if (trips.some((trip) => trip === undefined)) return loading()
    read(
      trips
        .filter((trip) => trip != null)
        .sort(
          (a, b) =>
            a.startDay - b.startDay ||
            a.name.localeCompare(b.name, 'zh-TW') ||
            a.id.localeCompare(b.id),
        ),
    )
  }

  function stopCards() {
    for (const card of cards.values()) card.stop()
    cards.clear()
  }

  function reportFailure() {
    failed = true
    stopCards()
    fail()
  }

  const stop = onSnapshot(
    memberships,
    { includeMetadataChanges: true },
    (snapshot) => {
      if (failed || snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return
      const ids = new Set(
        snapshot.docs.flatMap((membership) => membership.ref.parent.parent?.id ?? []),
      )
      for (const [id, card] of cards) {
        if (ids.has(id)) continue
        cards.delete(id)
        card.stop()
      }
      for (const id of ids) {
        if (cards.has(id)) continue
        const card: { trip: Trip | null | undefined; stop: () => void } = {
          trip: undefined,
          stop: observeTrip(
            db,
            id,
            (trip, fresh) => {
              if (!fresh || cards.get(id) !== card) return
              card.trip = trip
              publish()
            },
            (error: unknown) => {
              if (cards.get(id) !== card) return
              if (!(error instanceof FirebaseError) || error.code !== 'permission-denied')
                return reportFailure()
              card.trip = null
              publish()
            },
          ),
        }
        cards.set(id, card)
      }
      publish()
    },
    reportFailure,
  )

  return () => {
    failed = true
    stopCards()
    stop()
  }
}

export function newTripId(db: Firestore) {
  return doc(collection(db, 'trips')).id
}

export async function createTrip(
  db: Firestore,
  user: Pick<User, 'uid' | 'email'>,
  id: string,
  value: TripValues,
) {
  const { uid } = user
  const memberSummary = await readMemberSummary(db, user, '旅程擁有者')
  const root = doc(db, 'trips', id)
  const now = serverTimestamp()

  try {
    await runTransaction(db, async (transaction) => {
      transaction.set(root, {
        ...value,
        ownerId: uid,
        status: 'active',
        createdAt: now,
        updatedAt: now,
      })
      transaction.set(doc(root, 'tripMembers', uid), {
        uid,
        role: 'owner',
        status: 'active',
        ...memberSummary,
        joinedAt: now,
      })
      transaction.set(doc(root, 'meta', 'scheduleInputs'), { revision: 0, updatedAt: now })
    })
  } catch (error) {
    // 建立回應遺失後可用原識別重試，已建立的旅程仍只有一份。
    const existing = await getTrip(db, id).catch(() => null)
    if (existing?.ownerId !== uid) throw error
    const keys = Object.keys(value) as Array<keyof TripValues>
    if (keys.some((key) => existing[key] !== value[key])) {
      throw new TripChangedError('旅程已建立，這次修改尚未儲存。請關閉表單，從清單開啟後編輯。')
    }
  }
}

function changedSettings(before: TripValues, after: TripValues) {
  return (
    before.destination !== after.destination ||
    before.startDay !== after.startDay ||
    before.endDay !== after.endDay ||
    before.timeZone !== after.timeZone
  )
}

export async function updateTrip(db: Firestore, trip: Trip, value: TripValues) {
  const root = doc(db, 'trips', trip.id)
  const revision = doc(root, 'meta', 'scheduleInputs')
  await runTransaction(db, async (transaction) => {
    const current = await transaction.get(root)
    if (
      !current.exists() ||
      !decodeTrip(trip.id, current.data()).updatedAt.isEqual(trip.updatedAt)
    ) {
      throw new TripChangedError('這趟旅程已有新版本，請重新載入後再編輯。')
    }

    if (changedSettings(trip, value)) {
      const affectedDays = Array.from(
        { length: trip.endDay - trip.startDay + 1 },
        (_, index) => trip.startDay + index,
      ).filter(
        (day) => value.timeZone !== trip.timeZone || day < value.startDay || day > value.endDay,
      )
      const plans = await Promise.all(
        affectedDays.map((day) => transaction.get(doc(root, 'days', String(day)))),
      )
      const migrated = plans.flatMap((document) => {
        if (!document.exists()) return []
        const plan = decodeSavedDay(document.data(), document.id)
        if (plan.day < value.startDay || plan.day > value.endDay) {
          if (plan.draft.items.length > 0)
            throw new TripCalendarLockedError(
              '新日期會排除已有行程的日期。請先移動或清空受影響的行程。',
            )
          return []
        }
        if (!itineraryFitsTimeZone(plan.day, plan.draft, value.timeZone)) {
          throw new TripCalendarLockedError(
            '新時區的時間切換與已有行程衝突。請先調整受影響的活動時間。',
          )
        }
        return [{ reference: document.ref, revision: plan.revision + 1 }]
      })
      const currentRevision = (await transaction.get(revision)).data()?.revision
      if (!Number.isSafeInteger(currentRevision)) throw new Error('找不到有效的排程輸入版本。')
      for (const plan of migrated) {
        transaction.update(plan.reference, {
          timeZone: value.timeZone,
          revision: plan.revision,
          updatedAt: serverTimestamp(),
          move: deleteField(),
          rescue: deleteField(),
        })
      }
      transaction.set(revision, {
        revision: currentRevision + 1,
        updatedAt: serverTimestamp(),
        mutation: { kind: 'trip-settings', sourceId: trip.id, operation: 'update' },
      })
    }
    transaction.update(root, { ...value, updatedAt: serverTimestamp() })
  })
}
