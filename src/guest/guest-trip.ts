import { placeCategories } from '../places/place'
import { visitPlaceDetails } from '../scheduling/place-visit'
import type { PlaceValues } from '../places/place'
import { draftPlace, placeValues } from '../places/place-draft'
import type { PlaceVote } from '../places/vote-store'
import type { DayDraft } from '../scheduling/manual-day'
import { sameScheduleValue } from '../scheduling/rebase-day'
import { rescuePrefixIds } from '../scheduling/rescue-anchors'
import type { ScheduleCandidate } from '../scheduling/greedy-schedule'
import type { RescueChange } from '../scheduling/rescue-changes'
import type { RescueEvent, rescuePlan } from '../scheduling/rescue-plan'
import { validateTripDraft } from '../trips/trip-calendar'
import type { TripValues } from '../trips/trip-calendar'

export const guestPreferenceOwner = 'local-self'
export interface GuestPlace extends PlaceValues {
  id: string
  mustVisit: boolean
}
export interface GuestDay {
  day: number
  revision: number
  draft: DayDraft
}
export interface GuestRescueHistory {
  id: string
  day: number
  event: RescueEvent
  context: Parameters<typeof rescuePlan>[4]
  authorId: typeof guestPreferenceOwner
  inputRevision: number
  dayRevision: number
  appliedRevision: number
  createdAt: number
  cost: number
  changes: RescueChange[]
}
export interface GuestTrip {
  schema: 1
  kind: 'custom-guest'
  localId: string
  revision: number
  settings: TripValues
  places: GuestPlace[]
  votes: PlaceVote[]
  days: GuestDay[]
  rescueHistory: GuestRescueHistory[]
}

export function createGuestTrip(settings: TripValues): GuestTrip {
  if (!Number.isSafeInteger(settings.startDay) || !Number.isSafeInteger(settings.endDay))
    throw new Error('請確認本機旅程日期。')
  const checked = validateTripDraft({
    ...settings,
    startDate: new Date(settings.startDay * 86400000).toISOString().slice(0, 10),
    endDate: new Date(settings.endDay * 86400000).toISOString().slice(0, 10),
  })
  if (!checked.ok) throw new Error(checked.message)
  return {
    schema: 1,
    kind: 'custom-guest',
    localId: crypto.randomUUID(),
    revision: 1,
    settings: checked.value,
    places: [],
    votes: [],
    rescueHistory: [],
    days: Array.from(
      { length: checked.value.endDay - checked.value.startDay + 1 },
      (_, index) => ({
        day: checked.value.startDay + index,
        revision: 0,
        draft: {
          start: 540,
          end: 1080,
          mode: 'walking',
          origin: null,
          destination: null,
          items: [],
          overrides: [],
        },
      }),
    ),
  }
}

function nextRevision(trip: GuestTrip) {
  if (
    trip.kind !== 'custom-guest' ||
    !Number.isSafeInteger(trip.revision) ||
    trip.revision < 1 ||
    trip.revision >= Number.MAX_SAFE_INTEGER
  )
    throw new Error('本機旅程識別或版本無法辨識。')
  return trip.revision + 1
}

export function upsertGuestPlace(
  trip: GuestTrip,
  id: string,
  value: PlaceValues,
  options?: { mustVisit: boolean; preferred: boolean },
): GuestTrip {
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/u.test(id)) throw new Error('景點識別格式有誤。')
  if (!Object.hasOwn(placeCategories, value.category)) throw new Error('請選擇有效的景點分類。')
  const checked = placeValues(draftPlace(value))
  const existing = trip.places.find((place) => place.id === id)
  if (!existing && trip.places.length >= 60) throw new Error('本機旅程最多收藏 60 個景點。')
  const place: GuestPlace = { ...checked, id, mustVisit: options?.mustVisit ?? existing?.mustVisit ?? false }
  return {
    ...trip,
    revision: nextRevision(trip),
    votes: options ? guestVotes(trip, id, options.preferred) : trip.votes,
    places: existing
      ? trip.places.map((current) => (current.id === id ? place : current))
      : [...trip.places, place],
  }
}

export function setGuestVote(trip: GuestTrip, placeId: string, selected: boolean): GuestTrip {
  if (typeof selected !== 'boolean' || !trip.places.some(({ id }) => id === placeId))
    throw new Error('請選擇本機旅程中的景點。')
  return { ...trip, revision: nextRevision(trip), votes: guestVotes(trip, placeId, selected) }
}

function guestVotes(trip: GuestTrip, placeId: string, selected: boolean) {
  const votes = trip.votes.filter((vote) => vote.placeId !== placeId)
  if (selected) votes.push({ voterId: guestPreferenceOwner, placeId })
  return votes
}

export function guestScheduleInput(trip: GuestTrip, day: number) {
  const entry = trip.days.find((current) => current.day === day)
  if (!entry) throw new Error('這天不在本機旅程範圍內。')
  const original = entry.draft
  const prefix = rescuePrefixIds(original)
  const anchors = original.items.filter(
    (item) => item.kind === 'fixed' || item.completed || prefix.has(item.id),
  )
  const locked = new Set(anchors.flatMap(({ placeId }) => placeId ?? []))
  const relocated = new Set<string>()
  const candidates: ScheduleCandidate[] = trip.places
    .filter(({ id }) => !locked.has(id))
    .map((place): ScheduleCandidate => {
      const previous = original.items.find(
        (item) => item.kind === 'visit' && !item.completed && item.placeId === place.id,
      )
      if (previous && !sameScheduleValue(previous.location, place.location))
        relocated.add(previous.id)
      return {
        item: {
          id: previous?.id ?? `guest-${day}-${place.id}`,
          placeId: place.id,
          kind: 'visit',
          ...visitPlaceDetails(place, day),
          minutes: previous?.minutes ?? place.stayMinutes,
          start: null,
          ...(previous?.routeRevision === undefined
            ? {}
            : { routeRevision: previous.routeRevision }),
        },
        votes: trip.votes.filter(
          ({ voterId, placeId }) => voterId === guestPreferenceOwner && placeId === place.id,
        ).length,
        required: place.mustVisit,
      }
    })
    .sort(
      (a, b) =>
        Number(b.required) - Number(a.required) ||
        b.votes - a.votes ||
        a.item.id.localeCompare(b.item.id, 'en'),
    )
  return {
    original,
    base: {
      ...original,
      items: anchors,
      overrides: original.overrides.filter(
        ({ from, to }) => !relocated.has(from) && !relocated.has(to),
      ),
    },
    candidates,
    date: { day, timeZone: trip.settings.timeZone },
    inputRevision: trip.revision,
    dayRevision: entry.revision,
  }
}
