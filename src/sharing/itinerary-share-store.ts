import { doc, runTransaction } from 'firebase/firestore'
import type { Firestore, Timestamp } from 'firebase/firestore'
import { decodeTrip } from '../trips/trip-store'
import { decodeSavedDay } from '../scheduling/day-store'
import { createItinerarySummary, selectedShareDates } from './itinerary-summary'
import type { ItinerarySummary } from './itinerary-summary'
import { calendarUid } from './itinerary-ics'
import type { CalendarKeys } from './itinerary-ics'

export interface ItinerarySharePreview {
  source: {
    tripId: string
    uid: string
    tripUpdatedAt: Timestamp
    days: { day: number; revision: number }[]
    calendarKeys?: CalendarKeys
  }
  summary: ItinerarySummary
}

export class ItineraryShareChangedError extends Error {
  constructor() {
    super('共用行程已有變更，請重新預覽。')
  }
}

export async function readItineraryShare(
  db: Firestore,
  tripId: string,
  uid: string,
  selected: number[],
): Promise<ItinerarySharePreview> {
  const root = doc(db, 'trips', tripId)
  return runTransaction(db, async (transaction) => {
    const tripSnapshot = await transaction.get(root)
    const membership = (await transaction.get(doc(root, 'tripMembers', uid))).data()
    if (
      !tripSnapshot.exists() ||
      membership?.uid !== uid ||
      membership.status !== 'active' ||
      !['owner', 'editor', 'viewer'].includes(membership.role)
    )
      throw new Error('目前無權分享這趟旅程。')
    const trip = decodeTrip(tripId, tripSnapshot.data())
    const dates = selectedShareDates(trip, selected)
    const snapshots = await Promise.all(
      dates.map((day) => transaction.get(doc(root, 'days', String(day)))),
    )
    const days = snapshots.map((snapshot) => {
      if (!snapshot.exists()) throw new Error('所選日期尚未儲存共用行程，請重新選取。')
      return decodeSavedDay(snapshot.data(), snapshot.id)
    })
    const summary = createItinerarySummary(trip, days, dates)
    const calendarKeys = Object.fromEntries(
      await Promise.all(
        days.map(async (record, index) => [
          summary.days[index].date,
          await Promise.all(
            record.draft.items.map(async (item) => ({
              uid: await calendarUid(tripId, item.id),
              revision: record.revision,
            })),
          ),
        ]),
      ),
    )
    return {
      source: {
        tripId,
        uid,
        tripUpdatedAt: trip.updatedAt,
        days: days.map(({ day, revision }) => ({ day, revision })),
        calendarKeys,
      },
      summary,
    }
  })
}

export async function confirmItineraryShare(
  db: Firestore,
  preview: ItinerarySharePreview,
): Promise<ItinerarySummary> {
  const { source } = preview
  const actual = await readItineraryShare(
    db,
    source.tripId,
    source.uid,
    source.days.map(({ day }) => day),
  )
  if (
    !actual.source.tripUpdatedAt.isEqual(source.tripUpdatedAt) ||
    JSON.stringify(actual.source.days) !== JSON.stringify(source.days) ||
    JSON.stringify(actual.source.calendarKeys) !== JSON.stringify(source.calendarKeys) ||
    JSON.stringify(actual.summary) !== JSON.stringify(preview.summary)
  )
    throw new ItineraryShareChangedError()
  return actual.summary
}
