import { googleMapsPlaceIdFor } from '../places/place-links'
import { fetchGooglePlaceLocation } from '../places/google-place-hours'
import type { PlaceLocation } from '../places/place'
import { calendarInstant } from './itinerary-timezone'
import { destinationId, evaluateDay, originId, resolveTravel } from './manual-day'
import type { DayDraft, DayItem, ItineraryPoint, ScheduleRow, TravelLeg } from './manual-day'
import type { LocalSchedulePlace } from './schedule-preview'

type Waypoint = PlaceLocation | { placeId: string }
type RouteStop = { id: string; waypoint: Waypoint; departure: number }
type Forecast = { start: number; end: number; percent: number; description?: string }

export type RainPreview = { itemId: string; now: number; until: number; location: PlaceLocation | null }
type WeatherStop = { row: ScheduleRow; unavailable?: string; hour?: Pick<Forecast, 'percent' | 'description'>; rain?: RainPreview }
export const hourMs = 3600000
export const rainThreshold = 50
const endpoint = '/__tripsync/maps-demo'
export type TravelPreview = Awaited<ReturnType<typeof previewGoogleTravel>>

function confirmedPlaceId(place?: LocalSchedulePlace) {
  return place && googleMapsPlaceIdFor(place)
}

async function readGoogle<T>(path: string, signal: AbortSignal, body?: object): Promise<T> {
  const result = await fetch(endpoint + path, { signal, ...(body && {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }) })
  if (!result.ok) {
    if (result.status === 429) throw new Error('Google Maps 的查詢額度暫時用完。')
    if (result.status === 401 || result.status === 403) throw new Error('Google Maps 未授權此次查詢。')
    throw new Error('Google Maps 暫時無法提供資料。')
  }
  return result.json() as Promise<T>
}

function routeChunks(draft: DayDraft, places: Map<string, LocalSchedulePlace>) {
  const chunks: RouteStop[][] = []
  let chunk: RouteStop[] = []
  const times = new Map(evaluateDay(draft).rows.map((row) => [row.id, row.ends]))
  function append(id: string, point: ItineraryPoint | DayItem, departure: number) {
    const place = 'placeId' in point && point.placeId ? places.get(point.placeId) : undefined
    const placeId = confirmedPlaceId(place)
    const waypoint = placeId ? { placeId } : point.location ?? place?.location
    if (!waypoint) {
      if (chunk.length > 1) chunks.push(chunk)
      chunk = []
      return
    }
    if (chunk.length === 27) {
      chunks.push(chunk)
      chunk = [chunk[26]]
    }
    chunk.push({ id, waypoint, departure })
  }
  const origin = draft.resume?.point ?? draft.origin
  if (origin) append(originId, origin, draft.resume?.at ?? draft.start)
  const anchorIndex = draft.items.findIndex(({ id }) => id === draft.resume?.afterId)
  for (const item of draft.items.slice(anchorIndex + 1)) append(item.id, item, times.get(item.id) ?? draft.start)
  if (draft.destination) append(destinationId, draft.destination, draft.end)
  if (chunk.length > 1) chunks.push(chunk)
  return chunks
}

const segmentKey = (from: string, to: string) => JSON.stringify([from, to])

async function lookupRoutes(draft: DayDraft, places: Map<string, LocalSchedulePlace>, day: number,
  timeZone: string, signal: AbortSignal) {
  type RouteResponse = { routes?: { legs?: { duration?: string; distanceMeters?: number }[] }[] }
  const groups = routeChunks(draft, places)
  const routeLegs = new Map<string, TravelLeg>()
  const failures: string[] = []
  for (const stops of groups) {
    if (signal.aborted) signal.throwIfAborted()
    try {
      const result = await readGoogle<RouteResponse>('/route', signal, {
        points: stops.map(({ waypoint }) => waypoint), mode: draft.mode,
        departure: calendarInstant(day, stops[0].departure, timeZone),
      })
      const legs = result.routes?.[0]?.legs
      if (!legs || legs.length !== stops.length - 1) throw new Error('找不到可用的 Google Maps 路線。')
      legs.forEach((leg, index) => {
        if (!/^\d+(?:\.\d+)?s$/u.test(leg.duration ?? '')) return
        const seconds = Number(leg.duration!.slice(0, -1))
        routeLegs.set(segmentKey(stops[index].id, stops[index + 1].id), {
          source: 'google', minutes: Math.ceil(seconds / 60), meters: leg.distanceMeters ?? null,
        })
      })
    } catch (error) {
      signal.throwIfAborted()
      failures.push(error instanceof Error ? error.message : 'Google Maps 暫時無法提供路線。')
    }
  }
  return { routeLegs, failures }
}

async function lookupWeather(location: PlaceLocation, signal: AbortSignal) {
  const query = new URLSearchParams({ lat: String(location.lat), lng: String(location.lng) })
  const value = await readGoogle<{ forecastHours?: {
    interval?: { startTime?: string; endTime?: string }
    precipitation?: { probability?: { percent?: number } }
    weatherCondition?: { description?: { text?: string } }
  }[] }>('/weather?' + query, signal)
  return (value.forecastHours ?? []).flatMap((hour): Forecast[] => {
    const start = Date.parse(hour.interval?.startTime ?? '')
    const end = Date.parse(hour.interval?.endTime ?? '')
    const percent = hour.precipitation?.probability?.percent
    return Number.isFinite(start) && end > start && typeof percent === 'number' && percent >= 0 && percent <= 100
      ? [{ start, end, percent, description: hour.weatherCondition?.description?.text }]
      : []
  })
}

export async function previewGoogleTravel(draft: DayDraft, places: readonly LocalSchedulePlace[], day: number,
  timeZone: string, signal: AbortSignal, now = Date.now()) {
  const byId = new Map(places.map((place) => [place.id, place]))
  const { routeLegs, failures } = await lookupRoutes(draft, byId, day, timeZone, signal)
  const evaluation = evaluateDay(draft, (from, to, fromId, toId) => {
    const original = resolveTravel(from, to, draft.mode, draft.overrides, fromId, toId)
    return original.source === 'override' ? original : routeLegs.get(segmentKey(fromId, toId)) ?? original
  })
  const forecastStart = Math.floor(now / hourMs) * hourMs
  const forecastEnd = forecastStart + 24 * hourMs
  const pending = new Map<string, Promise<Forecast[]>>()
  const base = new Map(evaluateDay(draft).rows.map((row) => [row.id, row.starts]))
  const dayStart = calendarInstant(day, draft.start, timeZone)
  const anchor = Math.max(draft.resume?.at ?? draft.start,
    dayStart === null ? draft.start : draft.start + Math.floor((now - dayStart) / 60000))
  const outdoor = evaluation.rows.filter((row) => !row.completed && row.kind === 'visit' && row.placeId &&
    byId.get(row.placeId)?.category === 'nature')
  const weather = await Promise.all(outdoor.map(async (row): Promise<WeatherStop> => {
    const place = row.placeId ? byId.get(row.placeId) : undefined
    const arrival = Math.max(row.starts, row.arrives)
    const instant = calendarInstant(day, arrival, timeZone)
    if (instant === null || instant < now || instant >= forecastEnd)
      return { row, unavailable: '不在未來 24 小時的預報範圍' }
    try {
      const placeId = confirmedPlaceId(place)
      const location = row.location ?? place?.location ?? (placeId ? await fetchGooglePlaceLocation(placeId) : null)
      signal.throwIfAborted()
      if (!location) return { row, unavailable: '缺少位置資料' }
      const key = `${location.lat},${location.lng}`
      let request = pending.get(key)
      if (!request) {
        request = lookupWeather(location, signal)
        pending.set(key, request)
      }
      const hours = await request
      const index = hours.findIndex((hour) => hour.start <= instant && hour.end > instant)
      if (index < 0) return { row, unavailable: '此時段沒有預報' }
      const hour = hours[index]
      let end = hour.end
      for (const next of hours.slice(index + 1)) {
        if (next.percent < rainThreshold || next.start !== end) break
        end = next.end
      }
      const until = Math.min(draft.end, arrival + Math.ceil((end - instant) / 60000))
      const rain: RainPreview | undefined = hour.percent >= rainThreshold && (base.get(row.id) ?? 0) > anchor && until > anchor
        ? { itemId: row.id, now: anchor, until, location: draft.resume?.point.location ?? draft.origin?.location ?? null }
        : undefined
      return { row, hour, rain }
    } catch (error: unknown) {
      signal.throwIfAborted()
      return { row, unavailable: error instanceof Error ? error.message : '天氣查詢暫時無法使用' }
    }
  }))
  return { evaluation, failures: [...new Set(failures)], weather }
}
