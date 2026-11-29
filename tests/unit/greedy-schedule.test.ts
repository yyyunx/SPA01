import { describe, expect, it } from 'vitest'
import { greedySchedule } from '../../src/scheduling/greedy-schedule'
import type { ScheduleCandidate } from '../../src/scheduling/greedy-schedule'
import type { DayDraft, DayItem } from '../../src/scheduling/manual-day'

const location = { lat: 23, lng: 120 }
const base: DayDraft = {
  start: 540,
  end: 690,
  mode: 'walking',
  origin: null,
  destination: null,
  overrides: [],
  items: [],
}

function candidate(
  id: string,
  values: Partial<DayItem> = {},
  votes = 0,
  required = false,
): ScheduleCandidate {
  return {
    item: {
      id,
      kind: 'visit',
      placeId: id,
      name: id,
      location,
      minutes: 30,
      start: null,
      opening: null,
      ...values,
    },
    votes,
    required,
  }
}

describe('Greedy Insertion 單日智慧草稿', () => {
  it('可處理 20 個候選，超過上限時清楚拒絕', () => {
    const candidates = Array.from({ length: 20 }, (_, index) => candidate(`museum-${index}`))
    const day = { ...base, end: 1260 }
    expect(greedySchedule(day, candidates).draft.items).toHaveLength(20)
    expect(() => greedySchedule(day, [...candidates, candidate('overflow')])).toThrow(
      '最多 20 個候選',
    )
  })

  it('可行的必去即使負分也安排，可選零分則保留未排原因', () => {
    const origin = { name: '出發', location }
    const day = { ...base, origin, overrides: [{ from: 'origin', to: 'gallery', minutes: 40 }] }
    expect(greedySchedule(day, [candidate('gallery')]).unplaced).toEqual([
      expect.objectContaining({ id: 'gallery', reasons: ['low-score'] }),
    ])
    const longer = { ...day, overrides: [{ from: 'origin', to: 'gallery', minutes: 48 }] }
    expect(
      greedySchedule(longer, [candidate('gallery', {}, 0, true)]).insertions[0],
    ).toMatchObject({ id: 'gallery', score: -2 })
  })

  it('保留固定時間，依票數及減少的等待時間計算插入分數', () => {
    const fixed: DayItem = {
      id: 'appointment',
      kind: 'fixed',
      placeId: null,
      name: '已訂導覽',
      location,
      start: 600,
      minutes: 30,
      opening: null,
    }
    const museum = candidate('museum', { opening: [[540, 570]] }, 2)
    const draft = greedySchedule({ ...base, items: [fixed] }, [museum])
    expect(draft).toMatchObject({
      canApply: true,
      draft: { items: [museum.item, fixed] },
      insertions: [{ id: 'museum', score: 23, travelChange: 0, waitChange: -30 }],
      evaluation: {
        totalTravel: 0,
        totalWait: 30,
        rows: [
          { itemId: 'museum', starts: 540, ends: 570 },
          { itemId: 'appointment', starts: 600, ends: 630 },
        ],
      },
    })
  })

  it('同分時採穩定 ID，避開較長的手動交通且輸入順序不影響結果', () => {
    const day = {
      ...base,
      end: 570,
      origin: { name: '出發', location },
      overrides: [
        { from: 'origin', to: 'near-b', minutes: 2 },
        { from: 'origin', to: 'near-a', minutes: 2 },
        { from: 'origin', to: 'long', minutes: 6 },
      ],
    }
    const choices = ['near-b', 'long', 'near-a'].map((id) => candidate(id, { minutes: 20 }))
    const result = greedySchedule(day, choices)
    expect(greedySchedule(day, [...choices].reverse())).toEqual(result)
    expect(result).toMatchObject({
      draft: { items: [{ id: 'near-a' }] },
      insertions: [{ id: 'near-a', score: 9.5, travelChange: 2, waitChange: 0 }],
      evaluation: { rows: [{ starts: 542, transit: { source: 'override' } }] },
    })
  })

  it('安排可行的必去，對休館和交通待補提供原因並阻擋不完整草稿', () => {
    const required = candidate('required', { opening: [[540, 690]] }, 0, true)
    const closed = candidate('closed', { opening: [] }, 12, true)
    const missingPosition = candidate('missing', { location: null }, 8)
    const result = greedySchedule({ ...base, origin: { name: '出發', location } }, [
      missingPosition,
      closed,
      required,
    ])
    expect(result.draft.items.map(({ id }) => id)).toEqual(['required'])
    expect(result.canApply).toBe(false)
    expect(result.unplaced).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'closed', required: true, reasons: ['closed'] }),
        expect.objectContaining({ id: 'missing', required: false, reasons: ['travel-missing'] }),
      ]),
    )
  })
})
