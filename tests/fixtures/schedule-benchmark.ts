import type { ScheduleCandidate } from '../../src/scheduling/greedy-schedule'
import type { DayDraft, DayItem } from '../../src/scheduling/manual-day'

export const date = {
  day: Math.floor(Date.UTC(2026, 11, 4) / 86_400_000),
  timeZone: 'Asia/Taipei',
}
const fixed: DayItem[] = [600, 720, 900, 1050].map((start, index) => ({
  id: `fixed-${index}`,
  kind: 'fixed',
  placeId: null,
  name: `測試固定活動 ${index + 1}`,
  start,
  minutes: 20,
  opening: null,
  location: { lat: 22.99 + index * 0.002, lng: 120.2 },
}))
export const base: DayDraft = {
  start: 540,
  end: 1140,
  mode: 'walking',
  origin: null,
  destination: null,
  items: fixed,
  overrides: [],
}
export const candidates: ScheduleCandidate[] = Array.from({ length: 20 }, (_, index) => ({
  item: {
    id: `test-${index + 1}`,
    placeId: `test-${index + 1}`,
    kind: 'visit',
    name: `測試收藏 ${index + 1}`,
    start: null,
    minutes: 10 + (index % 4) * 5,
    opening: [[540 + (index % 3) * 30, 1130 - (index % 4) * 15]],
    location: { lat: 22.988 + (index % 5) * 0.002, lng: 120.197 + (index % 4) * 0.002 },
  },
  votes: index % 4,
  required: index === 3 || index === 6,
}))
