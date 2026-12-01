import {
  collection,
  doc,
  getDocFromServer,
  getDocsFromServer,
  query,
  where,
} from 'firebase/firestore'
import type { Firestore } from 'firebase/firestore'
import { decodePlace } from '../places/place-store'
import { readPlaceVotes } from '../places/vote-store'
import type { PlaceVote } from '../places/vote-store'
import { compareBaselineSchedules } from './baseline-comparison'
import { compareFairSchedules } from './compare-schedules'
import type { SchedulePreset } from './compare-schedules'
import {
  decodeSavedDay,
  newDay,
  saveDay,
  scheduledWeekday,
  ScheduleInputsChangedError,
} from './day-store'
import { fairSchedule } from './fair-schedule'
import { scheduleCandidateLimit } from './greedy-schedule'
import type { ScheduleCandidate } from './greedy-schedule'
import { greedyWithLocalSearch } from './local-search'
import type { DayDraft } from './manual-day'
import { sameScheduleValue } from './rebase-day'
import { rescuePrefixIds } from './rescue-anchors'
import type { PreferenceMetrics, ScheduleWeights } from './schedule-preferences'

interface SmartScheduleInputs {
  day: number
  timeZone: string
  dayRevision: number
  scheduleRevision: number
  base: DayDraft
  original: DayDraft
  candidates: ScheduleCandidate[]
  validVotes: PlaceVote[]
}

export interface SmartDraft {
  day: number
  timeZone: string
  dayRevision: number
  scheduleRevision: number
  result: ReturnType<typeof greedyWithLocalSearch>
  preferences?: PreferenceMetrics
}

export interface SmartScheduleOption {
  preset: SchedulePreset
  proposal: SmartDraft
}

async function smartItemId(day: number, revision: number, placeId: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(placeId))
  const suffix = Array.from(new Uint8Array(hash), (value) =>
    value.toString(16).padStart(2, '0'),
  ).join('')
  return `draft-${day}-${revision}-${suffix}`
}

export async function readSmartScheduleInputs(
  db: Firestore,
  tripId: string,
  day: number,
  timeZone: string,
): Promise<SmartScheduleInputs> {
  const root = doc(db, 'trips', tripId)
  const inputRef = doc(root, 'meta', 'scheduleInputs')
  const scheduleRevision = (await getDocFromServer(inputRef)).data()?.revision
  if (!Number.isSafeInteger(scheduleRevision) || scheduleRevision < 0) {
    throw new Error('目前無法讀取旅程的排程輸入版本。')
  }
  const dayRef = doc(root, 'days', String(day))
  const [places, roster, current, trip] = await Promise.all([
    getDocsFromServer(collection(root, 'places')),
    getDocsFromServer(query(collection(root, 'tripMembers'), where('status', '==', 'active'))),
    getDocFromServer(dayRef),
    getDocFromServer(root),
  ])
  const settings = trip.data()
  if (
    !settings ||
    settings.status !== 'active' ||
    settings.timeZone !== timeZone ||
    day < settings.startDay ||
    day > settings.endDay
  ) {
    throw new ScheduleInputsChangedError()
  }
  const saved = current.exists() ? decodeSavedDay(current.data(), String(day)) : undefined
  const dayRevision = saved?.revision ?? 0
  const original = saved?.draft ?? newDay()
  const prefix = rescuePrefixIds(original)
  const anchors = original.items.filter(
    (item) => item.kind === 'fixed' || item.completed || prefix.has(item.id),
  )
  const lockedPlaces = new Set(anchors.flatMap((item) => item.placeId ?? []))
  const choices = places.docs
    .filter((snap) => !lockedPlaces.has(snap.id))
    .map((snap) => decodePlace(snap.id, snap.data()))
  const active = new Set(roster.docs.map((member) => member.id))
  const votes = await readPlaceVotes(
    db,
    tripId,
    choices.map(({ id }) => id),
  )
  const validVotes = votes.filter(({ voterId }) => active.has(voterId))
  const counts = new Map<string, number>()
  for (const { placeId } of validVotes) {
    counts.set(placeId, (counts.get(placeId) ?? 0) + 1)
  }
  const after = await getDocFromServer(inputRef)
  if (after.data()?.revision !== scheduleRevision) throw new ScheduleInputsChangedError()
  const previousVisits = new Map(
    original.items
      .filter((item) => item.kind === 'visit' && !item.completed && item.placeId)
      .map((item) => [item.placeId, item]),
  )
  const relocated = new Set(
    choices.flatMap((place) => {
      const previous = previousVisits.get(place.id)
      return previous && !sameScheduleValue(previous.location, place.location)
        ? [previous.id]
        : []
    }),
  )
  const weekday = scheduledWeekday(day)
  const candidates = await Promise.all(
    choices.map(async (place): Promise<ScheduleCandidate> => {
      const previous = previousVisits.get(place.id)
      return {
        item: {
          id: previous?.id ?? (await smartItemId(day, dayRevision, place.id)),
          name: place.name,
          kind: 'visit',
          placeId: place.id,
          minutes: previous?.minutes ?? place.stayMinutes,
          location: place.location,
          opening: place.hours[weekday],
          start: null,
          ...(previous?.routeRevision === undefined
            ? {}
            : { routeRevision: previous.routeRevision }),
        },
        votes: counts.get(place.id) ?? 0,
        required: place.mustVisit,
      }
    }),
  )
  candidates.sort(
    (a, b) =>
      Number(b.required) - Number(a.required) ||
      b.votes - a.votes ||
      (a.item.id < b.item.id ? -1 : a.item.id === b.item.id ? 0 : 1),
  )
  return {
    day,
    timeZone,
    dayRevision,
    scheduleRevision,
    base: {
      ...original,
      items: anchors,
      overrides: original.overrides.filter(
        ({ from, to }) => !relocated.has(from) && !relocated.has(to),
      ),
    },
    original,
    candidates,
    validVotes,
  }
}

export function defaultScheduleSelection(candidates: SmartScheduleInputs['candidates']) {
  return new Set(candidates.slice(0, scheduleCandidateLimit).map(({ item }) => item.id))
}

function selectedScheduleCandidates(
  candidates: ScheduleCandidate[],
  selected: ReadonlySet<string>,
) {
  if (candidates.some(({ item, required }) => required && !selected.has(item.id))) {
    throw new Error('請先處理必去景點。單日候選上限為 20 個，必去景點須全部納入。')
  }
  return candidates.filter(({ item }) => selected.has(item.id))
}

export function createSmartDraft(
  {
    base,
    candidates,
    validVotes,
    day,
    timeZone,
    dayRevision,
    scheduleRevision,
  }: SmartScheduleInputs,
  selected = defaultScheduleSelection(candidates),
  fairness?: { viewerId: string; weights?: ScheduleWeights },
): SmartDraft {
  const date = { day, timeZone }
  const chosen = selectedScheduleCandidates(candidates, selected)
  const versions = { day, timeZone, dayRevision, scheduleRevision }
  if (fairness) {
    const { preferences, ...result } = fairSchedule(base, chosen, validVotes, {
      date,
      ...fairness,
    })
    return { ...versions, result, preferences }
  }
  return { ...versions, result: greedyWithLocalSearch(base, chosen, date) }
}

export function createBaselineComparisons(
  inputs: SmartScheduleInputs,
  selected: ReadonlySet<string>,
) {
  return compareBaselineSchedules(
    inputs.base,
    selectedScheduleCandidates(inputs.candidates, selected),
    inputs.original,
    { day: inputs.day, timeZone: inputs.timeZone },
  )
}

export function createSmartComparisons(
  {
    base,
    candidates,
    validVotes,
    day,
    timeZone,
    dayRevision,
    scheduleRevision,
  }: SmartScheduleInputs,
  selected: ReadonlySet<string>,
  viewerId: string,
) {
  const versions = { day, timeZone, dayRevision, scheduleRevision }
  const picked = selectedScheduleCandidates(candidates, selected)
  const result = compareFairSchedules(base, picked, validVotes, {
    date: { day, timeZone },
    viewerId,
  })
  function bind({ preferences, ...plan }: ReturnType<typeof fairSchedule>): SmartDraft {
    return { ...versions, result: plan, preferences }
  }
  const plans: SmartScheduleOption[] = result.plans.map(({ preset, plan }) => ({
    preset,
    proposal: bind(plan),
  }))
  return { plans, diagnostic: result.diagnostic ? bind(result.diagnostic) : null }
}

export function publishSmartDraft(db: Firestore, tripId: string, proposal: SmartDraft) {
  const { day, timeZone, dayRevision, scheduleRevision, result } = proposal
  if (!result.canApply) throw new Error('請先調整排程限制並重新產生智慧草稿。')
  return saveDay(db, tripId, day, timeZone, dayRevision, result.draft, scheduleRevision)
}
