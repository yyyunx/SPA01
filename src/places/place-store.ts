import {
  collection,
  doc,
  increment,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  Timestamp,
} from 'firebase/firestore'
import type { DocumentData, Firestore } from 'firebase/firestore'
import { placeCategories, weekdayKeys } from './place'
import type { OpeningDay, PlaceValues, Weekday } from './place'

export interface Place extends PlaceValues {
  id: string
  mustVisit: boolean
  createdBy: string
  updatedAt: Timestamp
}

export function decodePlace(id: string, raw: DocumentData): Place {
  const {
    name,
    category,
    location,
    sourceUrl,
    notes,
    stayMinutes,
    hours,
    mustVisit,
    createdBy,
    updatedAt,
  } = raw
  if (
    typeof name !== 'string' ||
    typeof category !== 'string' ||
    !Object.hasOwn(placeCategories, category) ||
    (location !== null &&
      (!location || !Number.isFinite(location.lat) || !Number.isFinite(location.lng))) ||
    typeof sourceUrl !== 'string' ||
    typeof notes !== 'string' ||
    !Number.isInteger(stayMinutes) ||
    !hours ||
    typeof mustVisit !== 'boolean' ||
    typeof createdBy !== 'string' ||
    !(updatedAt instanceof Timestamp)
  ) {
    throw new Error('景點資料格式有誤。')
  }
  const entries = weekdayKeys.map((day) => {
    const periods: { start: number; end: number }[] | null = hours[day]
    if (periods !== null && !Array.isArray(periods)) throw new Error('景點營業時間格式有誤。')
    const windows: OpeningDay = periods?.map(({ start, end }) => [start, end]) ?? null
    return [day, windows]
  })
  return {
    id,
    name,
    category: category as PlaceValues['category'],
    location,
    sourceUrl,
    notes,
    stayMinutes,
    hours: Object.fromEntries(entries) as Record<Weekday, OpeningDay>,
    mustVisit,
    createdBy,
    updatedAt,
  }
}

export function encodePlace(place: PlaceValues) {
  const hours = Object.fromEntries(
    weekdayKeys.map((day) => [
      day,
      place.hours[day]?.map(([start, end]) => ({ start, end })) ?? null,
    ]),
  )
  const { name, category, location, sourceUrl, notes, stayMinutes } = place
  return {
    name,
    category,
    location: location ? { lat: location.lat, lng: location.lng } : null,
    sourceUrl,
    notes,
    stayMinutes,
    hours,
  }
}

export function listenPlaces(
  db: Firestore,
  tripId: string,
  read: (places: Place[]) => void,
  fail: () => void,
) {
  return onSnapshot(
    collection(db, 'trips', tripId, 'places'),
    { includeMetadataChanges: true },
    (snapshot) => {
      if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return
      try {
        read(
          snapshot.docs
            .map((place) => decodePlace(place.id, place.data()))
            .sort((a, b) => a.name.localeCompare(b.name, 'zh-TW') || a.id.localeCompare(b.id)),
        )
      } catch {
        fail()
      }
    },
    fail,
  )
}

export function nextPlaceId(db: Firestore, tripId: string) {
  return doc(collection(db, 'trips', tripId, 'places')).id
}

export async function savePlace(
  db: Firestore,
  tripId: string,
  uid: string,
  placeId: string,
  value: PlaceValues,
  previous?: Place,
) {
  const root = doc(db, 'trips', tripId)
  const reference = doc(root, 'places', placeId)
  const capacity = doc(root, 'meta', 'placeCapacity')
  const revision = doc(root, 'meta', 'scheduleInputs')
  const data = encodePlace(value)
  await runTransaction(db, async (transaction) => {
    const existing = await transaction.get(reference)
    const now = serverTimestamp()
    let changedSchedule = true
    if (existing.exists()) {
      const current = decodePlace(placeId, existing.data())
      const before = encodePlace(current)
      if (JSON.stringify(before) === JSON.stringify(data)) return
      if (!previous?.updatedAt.isEqual(current.updatedAt))
        throw new Error('景點已由其他旅伴更新，請重新開啟後編輯。')
      changedSchedule =
        data.name !== before.name ||
        data.category !== before.category ||
        data.stayMinutes !== before.stayMinutes ||
        JSON.stringify(data.location) !== JSON.stringify(before.location) ||
        JSON.stringify(data.hours) !== JSON.stringify(before.hours)
      transaction.update(reference, { ...data, updatedAt: now })
    } else {
      if (previous) throw new Error('景點已由其他旅伴移除。')
      const count = (await transaction.get(capacity)).data()?.count ?? 0
      if (count >= 60) throw new Error('這趟旅程已有 60 個收藏，請先移除一個景點。')
      transaction.set(reference, {
        ...data,
        createdBy: uid,
        createdAt: now,
        updatedAt: now,
        mustVisit: false,
      })
      transaction.set(capacity, { count: count + 1, placeId, delta: 1, updatedAt: now })
    }
    if (changedSchedule)
      transaction.update(revision, {
        revision: increment(1),
        updatedAt: now,
        mutation: {
          kind: 'place',
          sourceId: placeId,
          operation: existing.exists() ? 'edit' : 'create',
        },
      })
  })
}

export async function removePlace(db: Firestore, tripId: string, place: Place) {
  const root = doc(db, 'trips', tripId)
  const reference = doc(root, 'places', place.id)
  const capacity = doc(root, 'meta', 'placeCapacity')
  await runTransaction(db, async (transaction) => {
    const existing = await transaction.get(reference)
    if (!existing.exists()) return
    if (!decodePlace(place.id, existing.data()).updatedAt.isEqual(place.updatedAt)) {
      throw new Error('景點已由其他旅伴更新，請核對後再移除。')
    }
    const count = (await transaction.get(capacity)).data()?.count
    if (!Number.isInteger(count) || count <= 0) throw new Error('找不到有效的收藏容量紀錄。')
    const now = serverTimestamp()
    transaction.delete(reference)
    transaction.set(capacity, { count: count - 1, placeId: place.id, delta: -1, updatedAt: now })
    transaction.update(doc(root, 'meta', 'scheduleInputs'), {
      revision: increment(1),
      updatedAt: now,
      mutation: { kind: 'place', sourceId: place.id, operation: 'delete' },
    })
  })
}

export async function setMustVisit(
  db: Firestore,
  tripId: string,
  placeId: string,
  required: boolean,
) {
  const root = doc(db, 'trips', tripId)
  const place = doc(root, 'places', placeId)
  await runTransaction(db, async (transaction) => {
    const current = await transaction.get(place)
    if (!current.exists()) throw new Error('這個景點已移除。')
    if (current.data().mustVisit === required) return
    const now = serverTimestamp()
    transaction.update(place, { mustVisit: required, updatedAt: now })
    transaction.update(doc(root, 'meta', 'scheduleInputs'), {
      revision: increment(1),
      updatedAt: now,
      mutation: { kind: 'place', sourceId: placeId, operation: 'must-visit' },
    })
  })
}
