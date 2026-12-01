import { itineraryFitsTimeZone } from './itinerary-timezone'
import { evaluateDay, originId, destinationId } from './manual-day'
import type { DayDraft, ItineraryPoint, ResumeAnchor } from './manual-day'

export const isLocalInteger = (
  value: unknown,
  minimum: number,
  maximum = Number.MAX_SAFE_INTEGER,
): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum && value <= maximum
export const isLocalText = (value: unknown, maximum = 100): value is string =>
  typeof value === 'string' &&
  value.trim().length > 0 &&
  value.length <= maximum &&
  !/\p{Cc}/u.test(value)
const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

function readPoint(value: unknown): ItineraryPoint | null {
  if (value === null) return null
  if (
    !isRecord(value) ||
    !isLocalText(value.name) ||
    (value.routeRevision !== undefined && !isLocalInteger(value.routeRevision, 0))
  )
    throw new Error()
  let location: ItineraryPoint['location'] = null
  if (value.location !== null) {
    if (
      !isRecord(value.location) ||
      typeof value.location.lat !== 'number' ||
      typeof value.location.lng !== 'number' ||
      !Number.isFinite(value.location.lat) ||
      !Number.isFinite(value.location.lng) ||
      Math.abs(value.location.lat) > 90 ||
      Math.abs(value.location.lng) > 180
    )
      throw new Error()
    location = { lat: value.location.lat, lng: value.location.lng }
  }
  return {
    name: value.name,
    location,
    ...(value.routeRevision === undefined ? {} : { routeRevision: value.routeRevision }),
  }
}

export function readLocalDay(value: unknown, day: number, timeZone: string): DayDraft {
  try {
    if (
      !isRecord(value) ||
      !isLocalInteger(value.start, 0, 1440) ||
      !isLocalInteger(value.end, 0, 1440) ||
      value.start >= value.end ||
      (value.mode !== 'walking' && value.mode !== 'driving') ||
      !Array.isArray(value.items) ||
      !Array.isArray(value.overrides)
    )
      throw new Error()
    const ids = new Set<string>([originId, destinationId])
    const items: DayDraft['items'] = value.items.map((item: unknown) => {
      if (
        !isRecord(item) ||
        !isLocalText(item.id, 128) ||
        ids.has(item.id) ||
        (item.kind !== 'visit' && item.kind !== 'fixed') ||
        (item.placeId !== null && !isLocalText(item.placeId, 128)) ||
        !isLocalInteger(item.minutes, 1, 1440) ||
        (item.start !== null && !isLocalInteger(item.start, 0, 1440)) ||
        (item.completed !== undefined && typeof item.completed !== 'boolean')
      )
        throw new Error()
      const point = readPoint(item)
      if (!point) throw new Error()
      const opening = item.opening
      if (
        opening !== null &&
        (!Array.isArray(opening) ||
          opening.length > 3 ||
          opening.some(
            (period, index) =>
              !Array.isArray(period) ||
              period.length !== 2 ||
              !isLocalInteger(period[0], 0, 1440) ||
              !isLocalInteger(period[1], 0, 1440) ||
              period[0] >= period[1] ||
              (index > 0 && opening[index - 1][1] > period[0]),
          ))
      )
        throw new Error()
      ids.add(item.id)
      return {
        ...point,
        id: item.id,
        kind: item.kind,
        placeId: item.placeId,
        minutes: item.minutes,
        start: item.start,
        opening,
        ...(item.completed === undefined ? {} : { completed: item.completed }),
      }
    })
    const overrides: DayDraft['overrides'] = value.overrides.map((leg: unknown) => {
      if (
        !isRecord(leg) ||
        !isLocalText(leg.from, 128) ||
        !isLocalText(leg.to, 128) ||
        !isLocalInteger(leg.minutes, 0, 1440) ||
        (leg.fromRouteRevision !== undefined && !isLocalInteger(leg.fromRouteRevision, 0)) ||
        (leg.toRouteRevision !== undefined && !isLocalInteger(leg.toRouteRevision, 0))
      )
        throw new Error()
      return {
        from: leg.from,
        to: leg.to,
        minutes: leg.minutes,
        ...(leg.fromRouteRevision === undefined
          ? {}
          : { fromRouteRevision: leg.fromRouteRevision }),
        ...(leg.toRouteRevision === undefined ? {} : { toRouteRevision: leg.toRouteRevision }),
      }
    })
    function readAnchor(raw: unknown): ResumeAnchor {
      if (
        !isRecord(raw) ||
        !isLocalInteger(raw.at, 0, 1440) ||
        (raw.afterId !== null &&
          (typeof raw.afterId !== 'string' || !items.some(({ id }) => id === raw.afterId)))
      )
        throw new Error()
      const point = readPoint(raw.point)
      if (!point) throw new Error()
      return { afterId: raw.afterId, at: raw.at, point }
    }
    let resume: DayDraft['resume']
    if (value.resume !== undefined) {
      if (
        !isRecord(value.resume) ||
        (value.resume.previous !== undefined && !Array.isArray(value.resume.previous))
      )
        throw new Error()
      resume = {
        ...readAnchor(value.resume),
        ...(value.resume.previous === undefined
          ? {}
          : { previous: value.resume.previous.map(readAnchor) }),
      }
    }
    const result: DayDraft = {
      start: value.start,
      end: value.end,
      mode: value.mode,
      origin: readPoint(value.origin),
      destination: readPoint(value.destination),
      items,
      overrides,
      ...(resume ? { resume } : {}),
    }
    if (!evaluateDay(result).canSave || !itineraryFitsTimeZone(day, result, timeZone))
      throw new Error()
    return result
  } catch {
    throw new Error('本機行程資料格式或時間限制有誤，原資料尚未覆寫。')
  }
}
