import {
  collection,
  doc,
  getDocFromServer,
  increment,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  Timestamp,
} from 'firebase/firestore'
import type { DocumentData, DocumentReference, Firestore, Transaction } from 'firebase/firestore'
import { isPlaceLocation, placeCategories, weekdayKeys } from './place'
import type { OpeningDay, PlaceValues, Weekday } from './place'
import { googleMapsLink, placeSourceLink } from './place-links'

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
    address,
    mapsUrl,
    notes,
    stayMinutes,
    hours,
    mustVisit,
    createdBy,
    updatedAt,
  } = raw
  if (
    typeof name !== 'string' || !name.trim() || name.length > 100 ||
    typeof category !== 'string' ||
    !Object.hasOwn(placeCategories, category) ||
    (location !== null && !isPlaceLocation(location)) ||
    typeof sourceUrl !== 'string' ||
    typeof notes !== 'string' || notes.length > 600 ||
    (address !== undefined && (typeof address !== 'string' || address.length > 240)) ||
    !Number.isInteger(stayMinutes) || stayMinutes < 1 || stayMinutes > 1440 ||
    !hours ||
    typeof mustVisit !== 'boolean' ||
    typeof createdBy !== 'string' ||
    !(updatedAt instanceof Timestamp)
  ) {
    throw new Error('景點資料格式有誤。')
  }
  const entries = weekdayKeys.map((day) => {
    const periods: { start: number; end: number }[] | null = hours[day]
    if (periods !== null && (!Array.isArray(periods) || periods.length > 3 ||
        periods.some(({ start, end }, index) =>
          !Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > 1440 ||
          start >= end || (index > 0 && periods[index - 1].end > start))))
      throw new Error('景點營業時間格式有誤。')
    const windows: OpeningDay = periods?.map(({ start, end }) => [start, end]) ?? null
    return [day, windows]
  })
  return {
    id,
    name,
    category: category as PlaceValues['category'],
    location,
    sourceUrl: placeSourceLink(sourceUrl),
    ...(typeof address === 'string' && address ? { address } : {}),
    ...(typeof mapsUrl === 'string' && googleMapsLink(mapsUrl) ? { mapsUrl } : {}),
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
    ...(place.address ? { address: place.address } : {}),
    ...(place.mapsUrl ? { mapsUrl: place.mapsUrl } : {}),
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

function createPlace(
  transaction: Transaction,
  root: DocumentReference,
  uid: string,
  placeId: string,
  data: ReturnType<typeof encodePlace>,
  count: number,
) {
  if (!Number.isInteger(count) || count < 0) throw new Error('找不到有效的收藏容量紀錄。')
  if (count >= 60) throw new Error('這趟旅程已有 60 個收藏，請先移除一個景點。')
  const now = serverTimestamp()
  transaction.set(doc(root, 'places', placeId), {
    ...data,
    createdBy: uid,
    createdAt: now,
    updatedAt: now,
    mustVisit: false,
  })
  transaction.set(doc(root, 'meta', 'placeCapacity'), {
    count: count + 1,
    placeId,
    delta: 1,
    updatedAt: now,
  })
  transaction.update(doc(root, 'meta', 'scheduleInputs'), {
    revision: increment(1),
    updatedAt: now,
    mutation: { kind: 'place', sourceId: placeId, operation: 'create' },
  })
}

export interface PlaceImportIdentity {
  batchId: string
  rowIndex: number
  placeId: string
}

export async function saveImportedPlace(
  db: Firestore,
  tripId: string,
  uid: string,
  row: PlaceImportIdentity,
  value: PlaceValues,
): Promise<'saved' | 'already-imported'> {
  if (
    !/^[A-Za-z0-9_-]{1,64}$/u.test(row.batchId) ||
    !Number.isInteger(row.rowIndex) ||
    row.rowIndex < 0 ||
    row.rowIndex >= 20 ||
    !/^[A-Za-z0-9_-]{1,128}$/u.test(row.placeId)
  )
    throw new Error('匯入列識別有誤。')
  const root = doc(db, 'trips', tripId)
  const receipt = doc(root, 'placeImportRows', `${row.batchId}_${row.rowIndex}`)
  try {
    return await runTransaction(db, async (transaction) => {
      const previous = await transaction.get(receipt)
      if (previous.exists()) {
        const saved = previous.data()
        if (
          saved.actorId !== uid ||
          saved.placeId !== row.placeId ||
          saved.batchId !== row.batchId ||
          saved.rowIndex !== row.rowIndex
        )
          throw new Error('此匯入列已由其他操作使用，請重新預覽。')
        return 'already-imported'
      }
      const [place, capacity] = await Promise.all([
        transaction.get(doc(root, 'places', row.placeId)),
        transaction.get(doc(root, 'meta', 'placeCapacity')),
      ])
      if (place.exists()) throw new Error('收藏識別已使用，請重新預覽。')
      const count = capacity.data()?.count ?? 0
      createPlace(transaction, root, uid, row.placeId, encodePlace(value), count)
      transaction.set(receipt, {
        batchId: row.batchId,
        rowIndex: row.rowIndex,
        placeId: row.placeId,
        actorId: uid,
        createdAt: serverTimestamp(),
      })
      return 'saved'
    })
  } catch (reason) {
    try {
      const actual = (await getDocFromServer(receipt)).data()
      if (
        actual &&
        actual.actorId === uid &&
        actual.placeId === row.placeId &&
        actual.batchId === row.batchId &&
        actual.rowIndex === row.rowIndex
      )
        return 'already-imported'
    } catch {
      /* 無法核對伺服器或已撤權時，保留原本失敗。 */
    }
    throw reason
  }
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
    let changedSchedule: boolean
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
      transaction.update(reference, {
        ...data,
        address: data.address ?? '',
        mapsUrl: data.mapsUrl ?? '',
        updatedAt: now,
      })
    } else {
      if (previous) throw new Error('景點已由其他旅伴移除。')
      const count = (await transaction.get(capacity)).data()?.count ?? 0
      createPlace(transaction, root, uid, placeId, data, count)
      return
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
