import { readLocalDay, isLocalInteger, isLocalText } from '../scheduling/local-day-format'
import { createGuestTrip, guestPreferenceOwner, upsertGuestPlace } from './guest-trip'
import type { GuestTrip, GuestRescueHistory } from './guest-trip'
import { rescueEventNames } from '../scheduling/rescue-plan'

const identifier = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/u.test(value)

export function decodeGuestTrip(value: unknown): GuestTrip {
  try {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error()
    const trip = value as GuestTrip
    if (
      trip.schema !== 1 ||
      trip.kind !== 'custom-guest' ||
      !identifier(trip.localId) ||
      !isLocalInteger(trip.revision, 1) ||
      'members' in trip ||
      !Array.isArray(trip.places) ||
      !Array.isArray(trip.votes) ||
      !Array.isArray(trip.days) ||
      !Array.isArray(trip.rescueHistory)
    )
      throw new Error()
    let normalized = createGuestTrip(trip.settings)
    const placeIds = new Set<string>()
    for (const place of trip.places) {
      if (
        !place ||
        !identifier(place.id) ||
        placeIds.has(place.id) ||
        typeof place.mustVisit !== 'boolean'
      )
        throw new Error()
      normalized = upsertGuestPlace(normalized, place.id, place)
      normalized.places.at(-1)!.mustVisit = place.mustVisit
      placeIds.add(place.id)
    }
    const voted = new Set<string>()
    for (const vote of trip.votes) {
      if (
        !vote ||
        vote.voterId !== guestPreferenceOwner ||
        !placeIds.has(vote.placeId) ||
        voted.has(vote.placeId)
      )
        throw new Error()
      voted.add(vote.placeId)
    }
    if (trip.days.length !== normalized.days.length) throw new Error()
    const itemIds = new Set<string>()
    const days = normalized.days.map(({ day }) => {
      const matches = trip.days.filter((entry) => entry?.day === day)
      if (matches.length !== 1 || !isLocalInteger(matches[0].revision, 0)) throw new Error()
      const draft = readLocalDay(matches[0].draft, day, normalized.settings.timeZone)
      for (const item of draft.items) {
        if (itemIds.has(item.id) || (item.placeId !== null && !placeIds.has(item.placeId)))
          throw new Error()
        itemIds.add(item.id)
      }
      return { day, revision: matches[0].revision, draft }
    })
    return {
      ...normalized,
      localId: trip.localId,
      revision: trip.revision,
      days,
      votes: trip.votes.map(({ voterId, placeId }) => ({ voterId, placeId })),
      rescueHistory: readHistory(trip.rescueHistory, trip, new Set(days.map(({ day }) => day))),
    }
  } catch {
    throw new Error('本機自訂旅程資料格式無法辨識，原資料尚未覆寫或刪除。')
  }
}

function readHistory(entries: GuestRescueHistory[], trip: GuestTrip, days: Set<number>) {
  const ids = new Set<string>()
  return entries.map((entry) => {
    const minute = (value: unknown) => isLocalInteger(value, 0, 1440)
    if (
      !entry ||
      !identifier(entry.id) ||
      ids.has(entry.id) ||
      !days.has(entry.day) ||
      entry.authorId !== guestPreferenceOwner ||
      !isLocalInteger(entry.createdAt, 0) ||
      !isLocalInteger(entry.inputRevision, 1) ||
      !isLocalInteger(entry.dayRevision, 0) ||
      entry.appliedRevision !== entry.inputRevision + 1 ||
      entry.appliedRevision > trip.revision ||
      typeof entry.cost !== 'number' ||
      !Number.isFinite(entry.cost) ||
      entry.cost < 0 ||
      entry.cost > 1 ||
      !Array.isArray(entry.changes)
    )
      throw new Error()
    const { event, context } = entry
    if (
      !context ||
      context.day !== entry.day ||
      context.timeZone !== trip.settings.timeZone ||
      !minute(context.now) ||
      !context.location ||
      !Number.isFinite(context.location.lat) ||
      !Number.isFinite(context.location.lng) ||
      Math.abs(context.location.lat) > 90 ||
      Math.abs(context.location.lng) > 180 ||
      (context.activeItemId !== undefined && !isLocalText(context.activeItemId, 128)) ||
      !event ||
      !Object.hasOwn(rescueEventNames, event.kind)
    )
      throw new Error()
    if (event.kind === 'delay' && !minute(event.availableAt)) throw new Error()
    if (event.kind === 'early-finish' && !minute(event.finishedAt)) throw new Error()
    if (
      (event.kind === 'closure' || event.kind === 'cancel' || event.kind === 'rain') &&
      (!Array.isArray(event.itemIds) ||
        !event.itemIds.length ||
        event.itemIds.some((id) => !isLocalText(id, 128)))
    )
      throw new Error()
    if (event.kind === 'rain' && !minute(event.until)) throw new Error()
    if (
      event.kind === 'traffic' &&
      (!Array.isArray(event.overrides) ||
        !event.overrides.length ||
        event.overrides.some(
          (leg) =>
            !leg ||
            !isLocalText(leg.from, 128) ||
            !isLocalText(leg.to, 128) ||
            !minute(leg.minutes),
        ))
    )
      throw new Error()
    for (const change of entry.changes) {
      if (
        !change ||
        !isLocalText(change.id, 128) ||
        !isLocalText(change.name) ||
        !['retained', 'shifted', 'removed', 'added'].includes(change.kind) ||
        (change.before !== null && !minute(change.before)) ||
        (change.after !== null && !minute(change.after)) ||
        (change.reason !== undefined && !isLocalText(change.reason, 500))
      )
        throw new Error()
    }
    ids.add(entry.id)
    return structuredClone(entry)
  })
}
