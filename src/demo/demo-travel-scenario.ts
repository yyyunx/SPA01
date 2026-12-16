import { evaluateDay, resolveTravel } from '../scheduling/manual-day'
import type { OpeningInterval } from '../places/place'
import type { DayDraft } from '../scheduling/manual-day'
import { rainThreshold, validTravelLocation } from '../scheduling/google-travel-preview'
import type { TravelPreview, WeatherStop } from '../scheduling/google-travel-preview'
import type { DemoPlace } from './demo-trip'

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
  const weather = evaluation.rows.map((row): WeatherStop => {
    const place = row.placeId ? byId.get(row.placeId) : undefined
    if (!validTravelLocation(row.location) && !validTravelLocation(place?.location))
      return { row, unavailable: '缺少有效位置' }
    const hour = Math.floor(row.arrives / 60)
    const rainy = dayIndex === 1 && hour >= 12 && hour < 19
    const percent = rainy ? 80 : dayIndex === 2 ? 25 : 15
    const outdoor = place?.setting === 'outdoor' || place?.category === 'nature'
    const before = original.rows.find(({ id }) => id === row.id)
    const until = Math.min(draft.end, 19 * 60)
    const rain = outdoor && percent >= rainThreshold && original.canSave && before &&
      !row.completed && row.kind === 'visit' && now < before.starts && until > Math.max(now, row.starts) && location
      ? { itemId: row.id, now, until, location } : undefined
    return { row, outdoor, rain, hour: {
      percent,
      temperature: (rainy ? 19 : 21) + (hour >= 11 && hour < 17 ? 3 : 0),
      description: rainy ? '陣雨' : '多雲',
      condition: rainy ? 'RAIN' : 'PARTLY_CLOUDY',
    } }
  })
  return { evaluation, weather, failures: [] }
}
