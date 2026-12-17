import { googleMapsPlaceIdFor } from '../places/place-links'
import { fetchGooglePlaceLocation, googleHoursEnabled } from '../places/google-place-hours'
import type { PlaceLocation } from '../places/place'
import { forecastDate, hourMs, lookupOpenMeteo, weatherArea } from './county-weather'
import type { CountyForecast, Forecast, StopForecast } from './county-weather'
import { calendarInstant } from './itinerary-timezone'
import { destinationId, evaluateDay, originId, resolveTravel } from './manual-day'
import type { DayDraft, DayItem, ItineraryPoint, ScheduleRow, TravelLeg } from './manual-day'
import type { LocalSchedulePlace } from './schedule-preview'

type Waypoint = PlaceLocation | { placeId: string }
type RouteStop = { id: string; waypoint: Waypoint; departure: number }
export type RainPreview = { itemId: string; now: number; until: number; location: PlaceLocation | null }
export type WeatherStop = { row: ScheduleRow; county?: string; unavailable?: string; hour?: StopForecast; outdoor?: boolean; rain?: RainPreview }
export const rainThreshold = 50
const endpoint = '/__tripsync/maps-demo'
export type TravelPreview = Awaited<ReturnType<typeof previewGoogleTravel>>

function confirmedPlaceId(place?: LocalSchedulePlace) {
  return place && googleMapsPlaceIdFor(place)
}

export function validTravelLocation(point?: PlaceLocation | null): point is PlaceLocation {
  return Boolean(point && Number.isFinite(point.lat) && Number.isFinite(point.lng) &&
    Math.abs(point.lat) <= 90 && Math.abs(point.lng) <= 180)
}

function stopLocation(point: ItineraryPoint, place?: LocalSchedulePlace) {
  return validTravelLocation(point.location) ? point.location
    : validTravelLocation(place?.location) ? place.location : null
}

export function travelInputKey(draft: DayDraft, places: readonly LocalSchedulePlace[]) {
  const ids = new Set(draft.items.map(({ placeId }) => placeId))
  return JSON.stringify([draft, places.filter(({ id }) => ids.has(id))
    .map(({ id, category, address, location, mapsUrl, sourceUrl }) =>
      [id, category, address, location, mapsUrl, sourceUrl])])
}

async function readGoogle<T>(path: string, signal: AbortSignal, body?: object): Promise<T> {
  const result = await fetch(endpoint + path, { signal, ...(body && {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }) })
  if (!result.ok) {
    const provider = path.startsWith('/weather?') ? 'Google 天氣' : 'Google 路線'
    if (result.status === 429) throw new Error(provider + '的查詢額度暫時用完。')
    if (result.status === 401 || result.status === 403) throw new Error(provider + '未授權此次查詢。')
    throw new Error(provider + '暫時無法提供資料。')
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
    const waypoint = stopLocation(point, place) ?? (placeId ? { placeId } : null)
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
  if (!groups.length && (draft.items.length > 1 || draft.origin || draft.resume || draft.destination))
    failures.push('相鄰站點缺少可供路線查詢的位置。')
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
        if (!/^\d+(?:\.\d+)?s$/u.test(leg.duration ?? '')) {
          failures.push('部分 Google 路段沒有回傳交通時間。')
          return
        }
        const seconds = Number(leg.duration!.slice(0, -1))
        if (!Number.isFinite(seconds) || seconds > 86400) {
          failures.push('部分 Google 路段的交通時間超出當日範圍。')
          return
        }
        const meters = leg.distanceMeters
        routeLegs.set(segmentKey(stops[index].id, stops[index + 1].id), {
          source: 'google', minutes: Math.ceil(seconds / 60),
          meters: typeof meters === 'number' && Number.isFinite(meters) && meters >= 0 ? meters : null,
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
    temperature?: { degrees?: number }
    weatherCondition?: { type?: string; description?: { text?: string } }
  }[] }>('/weather?' + query, signal)
  return (value.forecastHours ?? []).flatMap((hour): Forecast[] => {
    const start = Date.parse(hour.interval?.startTime ?? '')
    const end = Date.parse(hour.interval?.endTime ?? '')
    const percent = hour.precipitation?.probability?.percent
    const temperature = hour.temperature?.degrees
    if (!Number.isFinite(start) || !(end > start)) return []
    const probability = typeof percent === 'number' && Number.isFinite(percent) && percent >= 0 && percent <= 100 ? percent : null
    const degrees = typeof temperature === 'number' && Number.isFinite(temperature) ? temperature : null
    const description = hour.weatherCondition?.description?.text
    const condition = hour.weatherCondition?.type
    return probability !== null || degrees !== null || description || condition
      ? [{ start, end, percent: probability, temperature: degrees, description, condition }] : []
  })
}

export async function previewGoogleTravel(draft: DayDraft, places: readonly LocalSchedulePlace[], day: number,
  timeZone: string, signal: AbortSignal, now = Date.now()) {
  const byId = new Map(places.map((place) => [place.id, place]))
  const { routeLegs, failures } = googleHoursEnabled ? await lookupRoutes(draft, byId, day, timeZone, signal) : {
    routeLegs: new Map<string, TravelLeg>(),
    failures: draft.items.length > 1 || draft.origin || draft.destination
      ? ['此網站未啟用 Google 路線查詢，交通時間沿用行程估算。'] : [],
  }
  const evaluation = evaluateDay(draft, (from, to, fromId, toId) => {
    const original = resolveTravel(from, to, draft.mode, draft.overrides, fromId, toId)
    return original.source === 'override' ? original : routeLegs.get(segmentKey(fromId, toId)) ?? original
  })
  const today = Math.floor(Date.parse(new Intl.DateTimeFormat('sv-SE', { timeZone, dateStyle: 'short' }).format(now)) / (24 * hourMs))
  const pending = new Map<string, Promise<CountyForecast>>()
  const base = new Map(evaluateDay(draft).rows.map((row) => [row.id, row.starts]))
  const dayStart = calendarInstant(day, draft.start, timeZone)
  const anchor = Math.max(draft.resume?.at ?? draft.start,
    dayStart === null ? draft.start : draft.start + Math.floor((now - dayStart) / 60000))
  const weather = await Promise.all(evaluation.rows.map(async (row): Promise<WeatherStop> => {
    const place = row.placeId ? byId.get(row.placeId) : undefined
    const outdoor = place?.category === 'nature'
    const arrival = row.arrives
    const instant = calendarInstant(day, arrival, timeZone)
    const savedLocation = stopLocation(row, place)
    const placeId = confirmedPlaceId(place)
    if (instant === null) return { row, unavailable: '抵達時間無法對應當地時區' }
    try {
      const addressArea = !savedLocation && weatherArea(null, place?.address)
      const resolved = savedLocation ?? (!addressArea && placeId && googleHoursEnabled ? await fetchGooglePlaceLocation(placeId) : null)
      signal.throwIfAborted()
      const area = addressArea || weatherArea(validTravelLocation(resolved) ? resolved : null, place?.address)
      if (!area) return { row, unavailable: '缺少有效座標或可辨識的縣市地址' }
      const forecastDay = day + Math.floor(arrival / 1440)
      const key = JSON.stringify([area.key, forecastDay, timeZone])
      let forecast = pending.get(key)
      if (!forecast) {
        forecast = countyForecast(area, forecastDay, today, timeZone, now, signal, key)
        pending.set(key, forecast)
      }
      const { name: county, hours, unavailable } = await forecast
      const index = hours.findIndex((hour) => hour.start <= instant && hour.end > instant)
      if (index < 0) return { row, county, unavailable: unavailable ?? '此抵達時段沒有逐時預報' }
      const hour = hours[index]
      let end = hour.end
      for (const next of hours.slice(index + 1)) {
        if (next.percent === null || next.percent < rainThreshold || next.start !== end) break
        end = next.end
      }
      const until = Math.min(draft.end, arrival + Math.ceil((end - instant) / 60000))
      const rain: RainPreview | undefined = outdoor && !row.completed && row.kind === 'visit' &&
        hour.percent !== null && hour.percent >= rainThreshold && (base.get(row.id) ?? 0) > anchor &&
        until > Math.max(anchor, row.starts)
        ? { itemId: row.id, now: anchor, until, location: draft.resume?.point.location ?? draft.origin?.location ?? null }
        : undefined
      return { row, county, hour, rain, outdoor }
    } catch (error: unknown) {
      signal.throwIfAborted()
      return { row, unavailable: error instanceof Error ? error.message : '天氣查詢暫時無法使用' }
    }
  }))
  return { evaluation, failures: [...new Set(failures)], weather, counties: await Promise.all(pending.values()) }
}

const forecastCache = new Map<string, { expires: number; value: CountyForecast }>()

async function countyForecast(area: NonNullable<ReturnType<typeof weatherArea>>, day: number,
  today: number, timeZone: string, now: number, signal: AbortSignal, key: string): Promise<CountyForecast> {
  const empty = { date: forecastDate(day), name: area.name, hours: [] }
  if (day < today) return { ...empty, unavailable: '旅遊日期已過，無法查詢預報。' }
  if (day > today + 15) return { ...empty, unavailable: '旅遊日期超出預報範圍，目前尚未提供預報。' }
  const cached = forecastCache.get(key)
  if (cached && cached.expires > now) return cached.value
  const dayStart = calendarInstant(day, 0, timeZone)
  const dayEnd = calendarInstant(day + 1, 0, timeZone)
  const googleEnd = Math.floor(now / hourMs) * hourMs + 24 * hourMs
  let googleFailure = ''
  if (googleHoursEnabled && dayStart !== null && dayEnd !== null && dayEnd <= googleEnd) {
    try {
      const hours = (await lookupWeather(area.location, signal))
        .filter((hour) => hour.start >= dayStart && hour.start < dayEnd)
      if (hours.length) return cache({ ...empty, hours, source: 'Google 天氣' })
      googleFailure = 'Google 天氣未提供此日期的逐時預報。'
    } catch (error) {
      signal.throwIfAborted()
      googleFailure = error instanceof Error ? error.message : '無法連線到 Google 天氣。'
    }
  }
  try {
    const hours = await lookupOpenMeteo(area.location, day, timeZone, signal)
    return hours.length ? cache({ ...empty, hours, source: 'Open-Meteo' })
      : { ...empty, unavailable: '目前尚未提供此日期的逐時預報。' }
  } catch (error) {
    signal.throwIfAborted()
    const message = error instanceof Error ? error.message : '天氣服務暫時無法查詢。'
    return { ...empty, unavailable: [googleFailure, message].filter(Boolean).join(' ') }
  }

  function cache(value: CountyForecast) {
    if (forecastCache.size >= 100) forecastCache.delete(forecastCache.keys().next().value!)
    forecastCache.set(key, { value, expires: now + 15 * 60_000 })
    return value
  }
}
