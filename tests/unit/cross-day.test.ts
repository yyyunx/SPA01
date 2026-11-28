import { describe, expect, it } from 'vitest'
import { planCrossDayMove } from '../../src/scheduling/cross-day'
import { itineraryFitsTimeZone } from '../../src/scheduling/itinerary-timezone'
import type { DayDraft, DayItem } from '../../src/scheduling/manual-day'

const museum: DayItem = {
  id: 'museum',
  name: '美術館',
  kind: 'visit',
  placeId: 'museum-place',
  start: 600,
  minutes: 45,
  location: { lat: 23, lng: 120 },
  opening: [[570, 690]],
}
const first = {
  ...museum,
  id: 'first',
  name: '先行活動',
  kind: 'fixed' as const,
  placeId: null,
  start: 540,
  opening: null,
}
const blank: DayDraft = {
  start: 540,
  end: 1080,
  mode: 'walking',
  origin: null,
  destination: null,
  overrides: [],
  items: [],
}

describe('跨日行程預覽', () => {
  it('跳過夏令時間缺口造成的尾端衝突，選擇當天仍可行的位置', () => {
    const temporary = { ...museum, start: null, minutes: 30, opening: null }
    const scheduled = { ...first, start: 90, minutes: 20 }
    const destination = { ...blank, start: 0, items: [scheduled] }
    const day = Math.floor(Date.UTC(2027, 2, 14) / 86_400_000)
    const timeZone = 'America/New_York'
    const preview = planCrossDayMove(
      { ...blank, items: [temporary] },
      destination,
      museum.id,
      undefined,
      { day, timeZone },
    )
    expect(preview?.destination.items.map(({ id }) => id)).toEqual([museum.id, scheduled.id])
    expect(itineraryFitsTimeZone(day, preview!.destination, timeZone)).toBe(true)
  })

  it('把較早的固定活動插入目的日，不改動原有活動的次序', () => {
    const later = { ...first, id: 'later', start: 840 }
    const preview = planCrossDayMove(
      { ...blank, items: [first] },
      { ...blank, items: [later] },
      first.id,
    )
    expect(preview).toMatchObject({
      canApply: true,
      destination: { items: [{ id: first.id }, later] },
    })
  })

  it('景點移回舊日期時，不會恢復移動前的交通覆寫', () => {
    const source = {
      ...blank,
      items: [first, museum],
      overrides: [{ from: first.id, to: museum.id, minutes: 9 }],
    }
    const firstMove = planCrossDayMove(source, blank, museum.id)
    expect(firstMove).not.toBeNull()
    if (!firstMove) throw new Error('首次移日應可預覽。')
    const returnMove = planCrossDayMove(firstMove.destination, firstMove.source, museum.id)
    expect(
      returnMove?.destinationEvaluation.rows.find((row) => row.itemId === museum.id)?.transit,
    ).toMatchObject({ minutes: 0, source: 'estimate' })
    expect(returnMove?.moving.routeRevision).toBe(2)
  })

  it('只移動指定 ID，保留其他項目和時間，採目的日營業窗口', () => {
    const source = { ...blank, items: [first, museum] }
    const result = planCrossDayMove(source, blank, museum.id, [[600, 720]])
    expect(result).toMatchObject({
      canApply: true,
      source: { items: [first] },
      destination: { items: [{ ...museum, opening: [[600, 720]] }] },
    })
    expect(source.items).toEqual([first, museum])
    expect(blank.items).toEqual([])
  })

  it('目的日休館或已完工及重複項目不可套用', () => {
    const source = { ...blank, items: [museum] }
    expect(planCrossDayMove(source, blank, museum.id, [])).toMatchObject({
      canApply: false,
      destinationEvaluation: {
        issues: [expect.objectContaining({ code: 'closed', itemId: museum.id })],
      },
    })
    expect(
      planCrossDayMove({ ...source, items: [{ ...museum, completed: true }] }, blank, museum.id),
    ).toBeNull()
    expect(planCrossDayMove(source, source, museum.id)).toBeNull()
  })
})
