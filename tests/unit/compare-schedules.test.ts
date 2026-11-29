import { describe, expect, it } from 'vitest'
import { compareFairSchedules, nonDominatedPlans } from '../../src/scheduling/compare-schedules'
import type { ScheduleCandidate } from '../../src/scheduling/greedy-schedule'
import type { DayDraft } from '../../src/scheduling/manual-day'

const position = { lat: 23, lng: 120 }
const day: DayDraft = {
  start: 540,
  end: 600,
  mode: 'walking',
  origin: { name: '出發', location: position },
  destination: null,
  overrides: [],
  items: [],
}
function stop(id: string, votes = 0, minutes = 20): ScheduleCandidate {
  return {
    item: {
      id,
      name: id,
      kind: 'visit',
      placeId: id,
      location: position,
      start: null,
      minutes,
      opening: null,
    },
    votes,
    required: false,
  }
}

describe('三組多目標方案比較', () => {
  it('只保留互有取捨的非支配方案，按有序行程識別去重', () => {
    const input = [
      { key: '被支配', value: 2n, minimum: 3n, travel: 10, wait: 5 },
      { key: '景點價值高', value: 3n, minimum: 3n, travel: 10, wait: 5 },
      { key: '移動較少', value: 2n, minimum: 3n, travel: 5, wait: 3 },
      { key: '移動較少', value: 2n, minimum: 3n, travel: 5, wait: 3 },
    ]
    expect(nonDominatedPlans(input).map(({ key }) => key)).toEqual(['景點價值高', '移動較少'])
  })

  it('視三個預設的偏好選取不同方案，候選輸入順序不影響結果', () => {
    const candidates = [stop('a', 3), stop('b', 1)].map((candidate) => ({
      ...candidate,
      item: { ...candidate.item, start: 580 },
    }))
    const votes = ['a', 'a', 'a', 'b'].map((placeId, voterId) => ({
      placeId,
      voterId: String(voterId),
    }))
    const base = { ...day, overrides: [{ from: 'origin', to: 'a', minutes: 24 }] }
    const comparison = compareFairSchedules(base, candidates, votes)
    expect(comparison.plans.map(({ preset, plan }) => [preset, plan.draft.items[0]?.id])).toEqual(
      [
        ['balanced', 'a'],
        ['lessTravel', 'b'],
      ],
    )
    expect(
      comparison.plans.map(({ plan }) =>
        plan.evaluation.rows.map(({ starts, ends }) => [starts, ends]),
      ),
    ).toEqual([[[580, 600]], [[580, 600]]])
    expect(compareFairSchedules(base, [...candidates].reverse(), [...votes].reverse())).toEqual(
      comparison,
    )
  })

  it('即使兩個可行景點的少移動得分都為負，仍給少移動一個可調整景點', () => {
    const base = {
      ...day,
      overrides: [
        { from: 'origin', to: 'a', minutes: 32 },
        { from: 'origin', to: 'b', minutes: 55 },
        { from: 'a', to: 'b', minutes: 30 },
        { from: 'b', to: 'a', minutes: 30 },
      ],
    }
    const candidates = [stop('a', 1, 10), stop('b', 3, 5)]
    const votes = ['a', 'b', 'b', 'b'].map((placeId, voterId) => ({
      placeId,
      voterId: String(voterId),
    }))
    const plans = compareFairSchedules(base, candidates, votes).plans
    expect(
      plans.find(({ preset }) => preset === 'balanced')?.plan.draft.items.map(({ id }) => id),
    ).toEqual(['b'])
    expect(
      plans.find(({ preset }) => preset === 'lessTravel')?.plan.draft.items.map(({ id }) => id),
    ).toEqual(['a'])
    expect(plans.every(({ plan }) => plan.evaluation.canSave)).toBe(true)
  })

  it('空候選只回傳實際唯一方案，必去休館時只回傳診斷草稿', () => {
    const empty = compareFairSchedules(day, [], [])
    expect(empty.plans).toHaveLength(1)
    expect(empty.plans[0].plan.preferences.minimum).toBeNull()
    const open = stop('must')
    const closed = { ...open, required: true, item: { ...open.item, opening: [] } }
    const invalid = compareFairSchedules(day, [closed], [])
    expect(invalid.plans).toEqual([])
    expect(invalid.diagnostic?.canApply).toBe(false)
    expect(invalid.diagnostic?.unplaced[0]).toMatchObject({ required: true, reasons: ['closed'] })
  })

  it('單站路線超時但兩站可共同接通時，找得到非空的可行方案', () => {
    const base = {
      ...day,
      destination: { name: '終點', location: position },
      overrides: [
        { from: 'origin', to: 'b', minutes: 60 },
        { from: 'a', to: 'destination', minutes: 60 },
      ],
    }
    const result = compareFairSchedules(base, [stop('a'), stop('b')], [])
    expect(
      result.plans.some(({ plan }) => plan.draft.items.map(({ id }) => id).join(',') === 'a,b'),
    ).toBe(true)
    expect(result.plans.every(({ plan }) => plan.canApply)).toBe(true)
  })

  it('另用預設排序的同一草稿會依目前權重重新診斷未排原因', () => {
    const base = {
      ...day,
      overrides: [
        { from: 'origin', to: 'a', minutes: 34 },
        { from: 'origin', to: 'c', minutes: 17 },
        { from: 'c', to: 'a', minutes: 12 },
      ],
    }
    const b = stop('b', 1, 10)
    const choices = [
      stop('a', 0, 10),
      { ...b, item: { ...b.item, opening: [] } },
      stop('c', 0, 10),
    ]
    const outcome = compareFairSchedules(base, choices, [{ placeId: 'b', voterId: '旅伴' }])
    const reprioritized = outcome.plans.find(({ preset }) => preset === 'moreStops')?.plan
    expect(reprioritized?.draft.items).toEqual([])
    expect(
      reprioritized?.unplaced
        .filter(({ id }) => id === 'a' || id === 'c')
        .map(({ reasons }) => reasons),
    ).toEqual([['not-selected'], ['not-selected']])
  })
})
