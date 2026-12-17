import type { PlaceLocation } from '../places/place'
import { calendarInstant } from './itinerary-timezone'
import boundaries from './taiwan-weather-counties.json'

export type StopForecast = {
  percent: number | null
  temperature: number | null
  description?: string
  condition?: string
}
export type Forecast = StopForecast & { start: number; end: number }
export type CountyForecast = {
  name: string
  date: string
  hours: Forecast[]
  source?: 'Google 天氣' | 'Open-Meteo' | '模擬資料'
  unavailable?: string
}

export const hourMs = 3600000
export const countyBoundarySource = boundaries.url
const dayMs = 24 * hourMs
const counties = (boundaries.counties as [string, number[][][][]][]).map(([name, polygons]) => ({
  name, polygons, area: polygons.reduce((total, [outer]) => total + ringArea(outer), 0),
})).sort((a, b) => a.area - b.area)
const addressPattern = new RegExp(counties.map(({ name }) => name.replace('臺', '[臺台]')).join('|'), 'u')

function ringArea(ring: number[][]) {
  return Math.abs(ring.reduce((sum, [x, y], i) => {
    const [nextX, nextY] = ring[(i + 1) % ring.length]
    return sum + x * nextY - nextX * y
  }, 0))
}

function crossings(ring: number[][], lat: number) {
  const hits: number[] = []
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [x, y] = ring[i]
    const [previousX, previousY] = ring[j]
    if ((y > lat) !== (previousY > lat)) hits.push(x + (lat - y) * (previousX - x) / (previousY - y))
  }
  return hits
}

function contains(polygon: number[][][], { lat, lng }: PlaceLocation) {
  return polygon.flatMap((ring) => crossings(ring, lat)).filter((x) => x > lng).length % 2 === 1
}

function representative(polygons: number[][][][]): PlaceLocation {
  // Use the center of the widest internal slice of the largest part for address-only stops.
  const largest = polygons.reduce((best, polygon) => ringArea(polygon[0]) > ringArea(best[0]) ? polygon : best)
  const latitudes = largest[0].map(([, lat]) => lat)
  const south = Math.min(...latitudes)
  const north = Math.max(...latitudes)
  let best = { lat: south, lng: largest[0][0][0], width: 0 }
  for (const fraction of [0.2, 0.35, 0.5, 0.65, 0.8]) {
    const lat = south + fraction * (north - south)
    const hits = largest.flatMap((ring) => crossings(ring, lat)).sort((a, b) => a - b)
    for (let i = 0; i + 1 < hits.length; i += 2) {
      const width = hits[i + 1] - hits[i]
      if (width > best.width) best = { lat, lng: (hits[i] + hits[i + 1]) / 2, width }
    }
  }
  return { lat: best.lat, lng: best.lng }
}

export function weatherArea(location: PlaceLocation | null, address?: string) {
  const fromAddress = address?.match(addressPattern)?.[0].replace('台', '臺')
  // The dataset can include an enclosing county and a smaller city at the same point.
  const located = location && counties.find(({ polygons }) => polygons.some((polygon) => contains(polygon, location)))
  const county = located || counties.find(({ name }) => name === fromAddress)
  if (county) return { key: county.name, name: county.name, location: location ?? representative(county.polygons) }
  if (!location) return null
  const coords = location.lat.toFixed(2) + ', ' + location.lng.toFixed(2)
  return { key: coords, name: '座標附近（' + coords + '）', location }
}

export const forecastDate = (day: number) => new Date(day * dayMs).toISOString().slice(0, 10)

export async function lookupOpenMeteo(location: PlaceLocation, day: number, zone: string, signal: AbortSignal): Promise<Forecast[]> {
  const date = forecastDate(day)
  const url = new URL('https://api.open-meteo.com/v1/forecast')
  url.search = new URLSearchParams({
    latitude: String(location.lat), longitude: String(location.lng),
    hourly: 'temperature_2m,precipitation_probability,weather_code',
    timezone: zone, timeformat: 'unixtime', start_date: date, end_date: date,
  }).toString()
  let response: Response
  try {
    response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]) })
  } catch (error) {
    signal.throwIfAborted()
    throw new Error(error instanceof DOMException && error.name === 'TimeoutError'
      ? 'Open-Meteo 查詢逾時，請重新查詢。' : '無法連線到 Open-Meteo，請確認網路後重新查詢。', { cause: error })
  }
  if (response.status === 429) throw new Error('Open-Meteo 查詢額度暫時用完。')
  if (!response.ok) throw new Error('Open-Meteo 暫時無法提供資料（' + response.status + '）。')
  const { hourly } = await response.json() as { hourly?: {
    time?: number[]
    temperature_2m?: (number | null)[]
    precipitation_probability?: (number | null)[]
    weather_code?: (number | null)[]
  } }
  const start = calendarInstant(day, 0, zone)
  const end = calendarInstant(day + 1, 0, zone)
  if (start === null || end === null) return []
  return (hourly?.time ?? []).flatMap((time, index) => {
    const instant = time * 1000
    if (!Number.isFinite(instant) || instant < start || instant >= end) return []
    const temperature = hourly?.temperature_2m?.[index]
    const percent = hourly?.precipitation_probability?.[index]
    const code = hourly?.weather_code?.[index]
    const condition = code == null ? undefined : code === 0 ? 'CLEAR' : code <= 3 ? 'CLOUDY' :
      code <= 48 ? 'FOG' : code >= 95 ? 'THUNDER' : code >= 71 && code <= 77 || code === 85 || code === 86 ? 'SNOW' : 'RAIN'
    const description = condition && { CLEAR: '晴朗', CLOUDY: '有雲', FOG: '有霧', THUNDER: '雷雨', SNOW: '下雪', RAIN: '有雨' }[condition]
    if (temperature == null && percent == null && !condition) return []
    return [{
      start: instant, end: instant + hourMs, condition, description,
      temperature: typeof temperature === 'number' && Number.isFinite(temperature) ? temperature : null,
      percent: typeof percent === 'number' && percent >= 0 && percent <= 100 ? percent : null,
    }]
  })
}
