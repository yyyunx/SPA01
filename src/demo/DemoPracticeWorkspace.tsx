import GuestWorkspace from '../guest/GuestWorkspace'
import type { GuestRescueStore } from '../guest/GuestRescuePanel'
import {
  applyGuestRescueDraft,
  GuestChangedError,
  guestRescueInputs,
  nextGuestTripRevision,
  prepareGuestRescue,
} from '../guest/guest-store'
import { createGuestTrip } from '../guest/guest-trip'
import { decodeGuestTrip } from '../guest/guest-validation'
import type { TripValues } from '../trips/trip-calendar'
import { practiceTripKey, transactDemo } from './demo-store'

function read() {
  return transactDemo(practiceTripKey, (stored) => stored === undefined ? null : decodeGuestTrip(stored))
}

function create(settings: TripValues) {
  return transactDemo(practiceTripKey, (stored, store) => {
    if (stored !== undefined) throw new Error('此瀏覽器已有自訂示範旅程，請回到旅程或重新整理。')
    const trip = createGuestTrip(settings)
    store.add(trip, practiceTripKey)
    return trip
  })
}

function save(localId: string, revision: number, value: ReturnType<typeof createGuestTrip>) {
  return transactDemo(practiceTripKey, (stored, store) => {
    const current = stored === undefined ? null : decodeGuestTrip(stored)
    const updated = decodeGuestTrip(nextGuestTripRevision(current, localId, revision, value))
    store.put(updated, practiceTripKey)
    return updated
  })
}

async function currentTrip(localId: string, revision?: number) {
  const trip = await read()
  if (!trip || trip.localId !== localId || (revision !== undefined && trip.revision !== revision))
    throw new GuestChangedError()
  return trip
}

function createRescueStore(): GuestRescueStore {
  let preview: ReturnType<typeof prepareGuestRescue>['request'] | undefined
  return {
    read: async (localId, day) => guestRescueInputs(await currentTrip(localId), day),
    preview: async (localId, revision, event, context, selected) => {
      const trip = await currentTrip(localId, revision)
      const { request, result } = prepareGuestRescue(trip, event, context, selected)
      preview = request
      return { id: request.id, result }
    },
    apply: (localId, day, id) => transactDemo(practiceTripKey, (stored, store) => {
      const trip = stored === undefined ? null : decodeGuestTrip(stored)
      if (!trip || trip.localId !== localId) throw new GuestChangedError()
      if (trip.rescueHistory.some((entry) => entry.id === id && entry.day === day)) return trip
      if (!preview || preview.id !== id || preview.context.day !== day)
        throw new Error('救援草稿已有新版，請重新預覽。')
      const updated = decodeGuestTrip(applyGuestRescueDraft(trip, preview))
      store.put(updated, practiceTripKey)
      return updated
    }),
  }
}

const storage = { read, create, save, createRescueStore }

export default function DemoPracticeWorkspace() {
  return <GuestWorkspace demo={storage} />
}
