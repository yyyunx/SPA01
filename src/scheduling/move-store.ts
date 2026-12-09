import {
  deleteField,
  doc,
  getDocFromServer,
  runTransaction,
  serverTimestamp,
} from 'firebase/firestore'
import type { DocumentData, Firestore } from 'firebase/firestore'
import type { OpeningDay } from '../places/place'
import { decodePlace } from '../places/place-store'
import { planCrossDayMove } from './cross-day'
import { DayReviewError, decodeSavedDay, newDay, scheduledWeekday } from './day-store'
import type { SavedDay } from './day-store'
import { itineraryFitsTimeZone } from './itinerary-timezone'
import type { DayItem } from './manual-day'
import { sameScheduleValue } from './rebase-day'
import { rescuePrefixIds } from './rescue-anchors'

export class MoveVersionError extends Error {
  constructor() {
    super('來源日或目的日已有新版，請重新預覽跨日移動。')
  }
}

type MovePlan = NonNullable<ReturnType<typeof planCrossDayMove>>

interface MoveOperation {
  id: string
  from: number
  to: number
  itemId: string
  bucket: 'visits' | 'fixed'
  fromRevision: number
  toRevision: number
}

export interface CrossDayPreview {
  operation: MoveOperation
  timeZone: string
  plan: MovePlan
  fitsTimeZone: boolean
}

function candidateOpening(item: DayItem, to: number, data: DocumentData | undefined): OpeningDay {
  if (!data || !item.placeId) throw new DayReviewError('景點已從收藏移除，請先更新來源日。')
  const place = decodePlace(item.placeId, data)
  if (place.name !== item.name || !sameScheduleValue(place.location, item.location)) {
    throw new DayReviewError('景點的位置或名稱已更新，請先重新儲存來源日。')
  }
  return place.hours[scheduledWeekday(to)]
}

function previewFitsTimeZone(from: number, to: number, plan: MovePlan, timeZone: string) {
  return (
    plan.canApply &&
    itineraryFitsTimeZone(from, plan.source, timeZone) &&
    itineraryFitsTimeZone(to, plan.destination, timeZone)
  )
}

export async function previewMove(
  db: Firestore,
  tripId: string,
  source: SavedDay,
  to: number,
  destination: SavedDay | undefined,
  itemId: string,
  timeZone: string,
): Promise<CrossDayPreview> {
  if (source.day === to) throw new DayReviewError('請選擇不同的目的日期。')
  const item = source.draft.items.find((value) => value.id === itemId)
  if (!item || item.completed) throw new DayReviewError('這個項目已移除或完成，無法跨日移動。')
  if (rescuePrefixIds(source.draft).has(itemId))
    throw new DayReviewError('救援保留的已過或進行中活動不能跨日移動。')
  let opening: OpeningDay | undefined
  if (item.kind === 'visit' && item.placeId) {
    const place = await getDocFromServer(doc(db, 'trips', tripId, 'places', item.placeId))
    opening = candidateOpening(item, to, place.data())
  }
  const plan = planCrossDayMove(source.draft, destination?.draft ?? newDay(), itemId, opening, {
    day: to,
    timeZone,
  })
  if (!plan) throw new DayReviewError('無法在目的日放入這個項目。')
  return {
    plan,
    timeZone,
    fitsTimeZone: previewFitsTimeZone(source.day, to, plan, timeZone),
    operation: {
      id: crypto.randomUUID(),
      from: source.day,
      to,
      itemId,
      bucket: item.kind === 'fixed' ? 'fixed' : 'visits',
      fromRevision: source.revision,
      toRevision: destination?.revision ?? 0,
    },
  }
}

export async function applyMove(db: Firestore, tripId: string, preview: CrossDayPreview) {
  if (!preview.plan.canApply || !preview.fitsTimeZone)
    throw new DayReviewError('請先解決來源日或目的日的衝突。')
  const { operation, timeZone } = preview
  const { from, to, fromRevision, toRevision, itemId, bucket } = operation
  const tripRef = doc(db, 'trips', tripId)
  const sourceRef = doc(tripRef, 'days', String(from))
  const targetRef = doc(tripRef, 'days', String(to))
  await runTransaction(db, async (transaction) => {
    const [tripSnapshot, sourceSnapshot, targetSnapshot] = await Promise.all([
      transaction.get(tripRef),
      transaction.get(sourceRef),
      transaction.get(targetRef),
    ])
    const trip = tripSnapshot.data()
    const source = sourceSnapshot.data()
    const destination = targetSnapshot.data()
    if (
      source &&
      sameScheduleValue(source.move, operation) &&
      sameScheduleValue(destination?.move, operation)
    )
      return
    if (
      !trip ||
      !source ||
      trip.timeZone !== timeZone ||
      trip.status !== 'active' ||
      from < trip.startDay ||
      from > trip.endDay ||
      to < trip.startDay ||
      to > trip.endDay ||
      source.revision !== fromRevision ||
      (destination?.revision ?? 0) !== toRevision
    )
      throw new MoveVersionError()

    const fromDraft = decodeSavedDay(source, String(from)).draft
    const toDraft = destination ? decodeSavedDay(destination, String(to)).draft : newDay()
    const item = fromDraft.items.find((value) => value.id === itemId)
    if (!item || item.completed) throw new MoveVersionError()
    let opening: OpeningDay | undefined
    if (item.kind === 'visit' && item.placeId) {
      const place = await transaction.get(doc(tripRef, 'places', item.placeId))
      opening = candidateOpening(item, to, place.data())
    }
    const plan = planCrossDayMove(fromDraft, toDraft, itemId, opening, { day: to, timeZone })
    if (!plan || !sameScheduleValue(plan.moving.opening, preview.plan.moving.opening))
      throw new MoveVersionError()
    if (!previewFitsTimeZone(from, to, plan, timeZone))
      throw new DayReviewError('目前有行程衝突，請重新預覽跨日移動。')

    const { [itemId]: original, ...remaining } = source[bucket]
    const moved = {
      ...original,
      routeRevision: plan.moving.routeRevision,
      ...(opening === undefined
        ? {}
        : { opening: opening?.map(([start, end]) => ({ start, end })) ?? null }),
    }
    const now = serverTimestamp()
    transaction.update(sourceRef, {
      [bucket]: remaining,
      order: plan.source.items.map((item) => item.id),
      revision: fromRevision + 1,
      updatedAt: now,
      move: operation,
      rescue: deleteField(),
    })
    const targetPatch = {
      [bucket]: { ...destination?.[bucket], [itemId]: moved },
      order: plan.destination.items.map((item) => item.id),
      revision: toRevision + 1,
      updatedAt: now,
      move: operation,
    }
    if (destination) transaction.update(targetRef, { ...targetPatch, rescue: deleteField() })
    else {
      const { items, ...config } = toDraft
      void items
      transaction.set(targetRef, {
        day: to,
        timeZone,
        config,
        fixed: {},
        visits: {},
        completed: {},
        ...targetPatch,
      })
    }
  })
}
