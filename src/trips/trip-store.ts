import { FirebaseError } from 'firebase/app'
import type { User } from 'firebase/auth'
import {
  collection,
  collectionGroup,
  doc,
  getDocFromServer,
  getDocsFromServer,
  query,
  runTransaction,
  serverTimestamp,
  Timestamp,
  where,
} from 'firebase/firestore'
import type { DocumentData, Firestore } from 'firebase/firestore'
import { readProfile } from '../account/profile-store'
import type { TripValues } from './trip-calendar'

export interface Trip extends TripValues {
  id: string
  ownerId: string
  updatedAt: Timestamp
}

export class TripChangedError extends Error {}

function parseTrip(id: string, data: DocumentData): Trip {
  const {
    ownerId,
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
  return snapshot.exists() ? parseTrip(id, snapshot.data()) : null
}

export async function listTrips(db: Firestore, uid: string): Promise<Trip[]> {
  const memberships = await getDocsFromServer(
    query(
      collectionGroup(db, 'tripMembers'),
      where('uid', '==', uid),
      where('status', '==', 'active'),
    ),
  )
  const trips = await Promise.all(
    memberships.docs.map(async (membership) => {
      const id = membership.ref.parent.parent?.id
      if (!id) return null
      try {
        return await getTrip(db, id)
      } catch (error) {
        if (error instanceof FirebaseError && error.code === 'permission-denied') return null
        throw error
      }
    }),
  )
  return trips
    .filter((trip) => trip !== null)
    .sort(
      (a, b) =>
        a.startDay - b.startDay ||
        a.name.localeCompare(b.name, 'zh-TW') ||
        a.id.localeCompare(b.id),
    )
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
  const { uid, email } = user
  const privateProfile = await readProfile(db, uid)
  const root = doc(db, 'trips', id)
  const now = serverTimestamp()
  const privateEmail = email?.toLowerCase()
  const shared = (text: string | undefined, fallback = '') =>
    !text || (privateEmail && text.toLowerCase().includes(privateEmail)) ? fallback : text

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
        displayName: shared(privateProfile?.displayName, '旅程擁有者'),
        photoUrl: shared(privateProfile?.photoUrl),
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
      !parseTrip(trip.id, current.data()).updatedAt.isEqual(trip.updatedAt)
    ) {
      throw new TripChangedError('這趟旅程已有新版本，請重新載入後再編輯。')
    }

    if (changedSettings(trip, value)) {
      const currentRevision = (await transaction.get(revision)).data()?.revision
      if (!Number.isSafeInteger(currentRevision)) throw new Error('找不到有效的排程輸入版本。')
      transaction.set(revision, {
        revision: currentRevision + 1,
        updatedAt: serverTimestamp(),
        mutation: { kind: 'trip-settings', sourceId: trip.id, operation: 'update' },
      })
    }
    transaction.update(root, { ...value, updatedAt: serverTimestamp() })
  })
}
