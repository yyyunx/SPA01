import { evaluateDay, resolveTravel } from '../scheduling/manual-day'
import type { OpeningInterval } from '../places/place'
import type { DayDraft } from '../scheduling/manual-day'
import type { TravelPreview } from '../scheduling/google-travel-preview'
import type { DemoPlace } from './demo-trip'

export function demoTravelScenario(draft: DayDraft, places: readonly DemoPlace[]): TravelPreview {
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
  const outdoors = new Set(places.filter(({ setting }) => setting === 'outdoor').map(({ id }) => id))
  const now = Math.max(draft.start, draft.resume?.at ?? 0, 600)
  const location = draft.resume?.point.location ?? draft.origin?.location ?? null
  const weather = evaluation.rows.flatMap((row) => {
    if (!row.placeId || !outdoors.has(row.placeId) || row.completed) return []
    const before = original.rows.find(({ id }) => id === row.id)
    const rain = original.canSave && before && now < before.starts && draft.end > now && location
      ? { itemId: row.id, now, until: draft.end, location } : undefined
    return [{ row, hour: { percent: 80, description: '模擬陣雨' }, rain }]
  })
  return { evaluation, weather, failures: [] }
}
