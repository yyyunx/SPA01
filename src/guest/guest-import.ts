import type { PlaceValues } from '../places/place'
import type { DayDraft } from '../scheduling/manual-day'
import type { TripValues } from '../trips/trip-calendar'
import { decodeGuestTrip } from './guest-validation'

export interface GuestImportPlan {
  sourceId: string
  sourceRevision: number
  settings: TripValues
  places: { id: string; value: PlaceValues; mustVisit: boolean }[]
  days: { day: number; timeZone: string; draft: DayDraft }[]
}

/** 匯入僅取旅程白名單；登入身分與正式成員由後續帳號流程建立。 */
export function prepareGuestImport(value: unknown): GuestImportPlan {
  if (!value || typeof value !== 'object' || !('kind' in value) || value.kind !== 'custom-guest')
    throw new Error('只接受自己的本機旅程，虛構示範不可匯入私人帳號。')
  const trip = decodeGuestTrip(value)
  return {
    sourceId: trip.localId,
    sourceRevision: trip.revision,
    settings: structuredClone(trip.settings),
    places: trip.places.map(({ id, mustVisit, ...place }) => ({
      id,
      mustVisit,
      value: structuredClone(place),
    })),
    days: trip.days.map(({ day, draft }) => ({
      day,
      timeZone: trip.settings.timeZone,
      draft: structuredClone(draft),
    })),
  }
}

export function readGuestImportPlan(value: unknown): GuestImportPlan {
  if (!value || typeof value !== 'object') throw new Error('匯入快照格式有誤。')
  const plan = value as GuestImportPlan
  if (!Array.isArray(plan.places) || !Array.isArray(plan.days))
    throw new Error('匯入快照格式有誤。')
  return prepareGuestImport({
    schema: 1,
    kind: 'custom-guest',
    localId: plan.sourceId,
    revision: plan.sourceRevision,
    settings: plan.settings,
    places: plan.places.map(({ id, value, mustVisit }) => ({ ...value, id, mustVisit })),
    days: plan.days.map(({ day, draft }) => ({ day, revision: 0, draft })),
    votes: [],
    rescueHistory: [],
  })
}
