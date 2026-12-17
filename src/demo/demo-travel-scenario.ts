import { evaluateDay, resolveTravel } from '../scheduling/manual-day'
import type { OpeningInterval } from '../places/place'
import type { DayDraft } from '../scheduling/manual-day'
import { rainThreshold, validTravelLocation } from '../scheduling/google-travel-preview'
import type { TravelPreview, WeatherStop } from '../scheduling/google-travel-preview'
import { forecastDate, hourMs, weatherArea } from '../scheduling/county-weather'
import type { CountyForecast, StopForecast } from '../scheduling/county-weather'
import { calendarInstant } from '../scheduling/itinerary-timezone'
import { demoDates, type DemoPlace } from './demo-trip'

export function demoTravelScenario(draft: DayDraft, places: readonly DemoPlace[], dayIndex = 0): TravelPreview {
  const original = evaluateDay(draft)
  const items = draft.items.map((item) => {
    const row = original.rows.find(({ id }) => id === item.id)
    return item.placeId === 'demo-khh-195' && row && !item.completed
      ? { ...item, opening: [[0, row.ends - 15] satisfies OpeningInterval] }
      : item
  })
  const evaluation = evaluateDay({ ...draft, items }, (from, to, fromId, toId) => {
    const leg = resolveTravel(from, to, draft.mode, draft.overrides, fromId, toId)
    return leg.source === 'estimate' && leg.minutes !== null && leg.minutes > 0
      ? { ...leg, minutes: leg.minutes + 8 } : leg
  })
  const byId = new Map(places.map((place) => [place.id, place]))
  const now = Math.max(draft.start, draft.resume?.at ?? 0, 600)
  const location = draft.resume?.point.location ?? draft.origin?.location ?? null
  const counties = new Map<string, CountyForecast>()
  const day = demoDates[dayIndex] ?? demoDates[0]
  const midnight = calendarInstant(day, 0, 'Asia/Taipei')!

  function simulatedHour(hour: number): StopForecast {
    const rainy = dayIndex === 1 && hour >= 12 && hour < 19
    return {
      percent: rainy ? 80 : dayIndex === 2 ? 25 : 15,
      temperature: (rainy ? 19 : 21) + (hour >= 11 && hour < 17 ? 3 : 0),
      description: rainy ? '陣雨' : '多雲',
      condition: rainy ? 'RAIN' : 'PARTLY_CLOUDY',
    }
  }
  const weather = evaluation.rows.map((row): WeatherStop => {
    const place = row.placeId ? byId.get(row.placeId) : undefined
    const point = validTravelLocation(row.location) ? row.location
      : validTravelLocation(place?.location) ? place.location : null
    const area = weatherArea(point, place?.address)
    if (!area) return { row, unavailable: '缺少有效座標或可辨識的縣市地址' }
    if (!counties.has(area.key)) counties.set(area.key, {
      name: area.name, date: forecastDate(day), source: '模擬資料',
      hours: Array.from({ length: 24 }, (_, hour) => ({
        ...simulatedHour(hour), start: midnight + hour * hourMs, end: midnight + (hour + 1) * hourMs,
      })),
    })
    const arrivalHour = Math.floor(row.arrives / 60)
    const hour = counties.get(area.key)?.hours[arrivalHour] ?? simulatedHour(arrivalHour)
    const outdoor = place?.setting === 'outdoor' || place?.category === 'nature'
    const before = original.rows.find(({ id }) => id === row.id)
    const until = Math.min(draft.end, 19 * 60)
    const rain = outdoor && hour.percent !== null && hour.percent >= rainThreshold && original.canSave && before &&
      !row.completed && row.kind === 'visit' && now < before.starts && until > Math.max(now, row.starts) && location
      ? { itemId: row.id, now, until, location } : undefined
    return { row, county: area.name, outdoor, rain, hour }
  })
  return { evaluation, weather, failures: [], counties: [...counties.values()] }
}
