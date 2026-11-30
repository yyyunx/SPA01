import { describe, expect, it } from 'vitest'
import { evaluateDay } from '../../src/scheduling/manual-day'
import { itineraryFitsTimeZone } from '../../src/scheduling/itinerary-timezone'
import { newDay } from '../../src/scheduling/day-store'
import { planCrossDayMove } from '../../src/scheduling/cross-day'

describe('採用救援後的時間軸', () => {
  it('明確拒絕移出救援保留的前綴，未來活動仍可移日', () => {
    const location = { lat: 23, lng: 120 }
    const past = {
      id: 'past',
      name: '已過活動',
      kind: 'visit' as const,
      placeId: null,
      location,
      start: 540,
      minutes: 30,
      opening: null,
    }
    const future = { ...past, id: 'future', name: '未來活動', start: 720 }
    const source = {
      ...newDay(),
      items: [past, future],
      resume: { afterId: 'past', at: 660, point: { name: '目前位置', location } },
    }
    expect(planCrossDayMove(source, newDay(), 'past')).toBeNull()
    expect(planCrossDayMove(source, newDay(), 'future')?.canApply).toBe(true)
  })

  it('保留原前綴時刻，從目前位置和錨點開始計算剩餘行程', () => {
    const location = { lat: 23, lng: 120 }
    const draft = {
      ...newDay(),
      items: [
        {
          id: 'done',
          name: '已完成',
          kind: 'visit' as const,
          placeId: null,
          location,
          start: 540,
          minutes: 30,
          opening: null,
          completed: true,
        },
        {
          id: 'future',
          name: '後續',
          kind: 'visit' as const,
          placeId: null,
          location,
          start: 660,
          minutes: 30,
          opening: null,
        },
      ],
      resume: { afterId: 'done', at: 660, point: { name: '目前位置', location } },
    }
    const result = evaluateDay(draft)
    expect(result.canSave).toBe(true)
    expect(
      result.rows.map(({ starts, ends, waitMinutes }) => ({ starts, ends, waitMinutes })),
    ).toEqual([
      { starts: 540, ends: 570, waitMinutes: 0 },
      { starts: 660, ends: 690, waitMinutes: 0 },
    ])
    expect(
      itineraryFitsTimeZone(Math.floor(Date.UTC(2026, 11, 4) / 86400000), draft, 'Asia/Taipei'),
    ).toBe(true)
  })
})
