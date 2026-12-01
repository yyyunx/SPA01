import { expect, it } from 'vitest'
import { compareBaselineSchedules } from '../../src/scheduling/baseline-comparison'
import type { DayDraft, DayItem } from '../../src/scheduling/manual-day'
import type { ScheduleCandidate } from '../../src/scheduling/greedy-schedule'

const point = { lat: 23, lng: 120 }
const stop = (id: string, votes = 0): ScheduleCandidate => ({
  item: {
    id,
    name: id,
    kind: 'visit',
    placeId: id,
    location: point,
    minutes: 20,
    start: null,
    opening: null,
  },
  votes,
  required: false,
})
const fixed: DayItem = {
  ...stop('fixed').item,
  kind: 'fixed',
  placeId: null,
  start: 690,
  minutes: 30,
}
const base: DayDraft = {
  start: 540,
  end: 720,
  mode: 'walking',
  origin: null,
  destination: null,
  items: [fixed],
  overrides: [
    { from: 'a', to: 'b', minutes: 6 },
    { from: 'b', to: 'a', minutes: 4 },
    { from: 'a', to: 'c', minutes: 1 },
    { from: 'b', to: 'c', minutes: 7 },
    { from: 'c', to: 'a', minutes: 7 },
    { from: 'c', to: 'b', minutes: 3 },
  ],
}

it('四法共用交通與固定活動，人工原序、最近鄰及改善後差值可以重現', () => {
  const choices = [stop('a', 2), stop('b', 1), stop('c')]
  const original = { ...base, items: [choices[1].item, choices[0].item, choices[2].item, fixed] }
  const plans = compareBaselineSchedules(base, choices, original)
  expect(plans.map(({ method }) => method)).toEqual(['manual', 'nearest', 'greedy', 'local'])
  expect(plans.map(({ metrics }) => metrics.travel)).toEqual([5, 4, 5, 4])
  expect(plans.map(({ delta }) => delta.travel)).toEqual([0, -1, 0, -1])
  expect(plans[1].draft.items.map(({ id }) => id)).toEqual(['a', 'c', 'b', 'fixed'])
  for (const plan of plans) {
    expect(plan.evaluation.rows.find(({ id }) => id === 'fixed')).toMatchObject({ starts: 690 })
    expect(plan.canApply).toBe(true)
    expect(plan.metrics).toMatchObject({ visits: 3, votes: 3, highVotes: 1, conflicts: 0 })
  }
  expect(compareBaselineSchedules(base, [...choices].reverse(), original)).toEqual(plans)
})

it('全法對休館必去保留診斷，固定時間不能因搜尋而消失，沒有改善也如實為零', () => {
  const closed = { ...stop('closed'), required: true }
  closed.item.opening = []
  const plans = compareBaselineSchedules(base, [closed], base)
  for (const plan of plans) {
    expect(plan.canApply).toBe(false)
    expect(plan.draft.items).toEqual([fixed])
    expect(plan.unplaced).toEqual([
      expect.objectContaining({ required: true, reasons: ['closed', 'day-overflow'] }),
    ])
    expect(plan.delta.travel).toBe(0)
    expect(plan.metrics.required).toBe(0)
  }
})

it('最近鄰必須使用覆寫的有向交通與起點，而且不能先選較近的可選景點犧牲必去', () => {
  const required = { ...stop('required'), required: true }
  const optional = stop('optional')
  const short = {
    ...base,
    end: 570,
    items: [],
    origin: { name: '起點', location: point },
    overrides: [
      { from: 'origin', to: 'required', minutes: 5 },
      { from: 'origin', to: 'optional', minutes: 1 },
    ],
  }
  const nearest = compareBaselineSchedules(short, [optional, required], short)[1]
  expect(nearest.draft.items.map(({ id }) => id)).toEqual(['required'])
  expect(nearest.metrics.travel).toBe(5)
  expect(nearest.canApply).toBe(true)
})
