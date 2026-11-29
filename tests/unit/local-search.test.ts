import { describe, expect, it } from 'vitest'
import { greedySchedule } from '../../src/scheduling/greedy-schedule'
import type { ScheduleCandidate } from '../../src/scheduling/greedy-schedule'
import { greedyWithLocalSearch, improveSchedule } from '../../src/scheduling/local-search'
import type { DayDraft, DayItem } from '../../src/scheduling/manual-day'

const point = { lat: 23, lng: 120 }
const day: DayDraft = {
  start: 540,
  end: 720,
  mode: 'walking',
  origin: null,
  destination: null,
  overrides: [],
  items: [],
}

function stop(id: string, votes = 0): ScheduleCandidate {
  return {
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
  }
}

const bookend: DayItem = {
  id: 'fixed',
  name: '付訂金的活動',
  kind: 'fixed',
  placeId: null,
  location: point,
  minutes: 30,
  start: 690,
  opening: null,
}

describe('Greedy Insertion 加 Local Search', () => {
  it('可以移位減少交通，且固定活動在原訂時間開始', () => {
    const base = {
      ...day,
      items: [bookend],
      overrides: [
        { from: 'a', to: 'b', minutes: 6 },
        { from: 'b', to: 'a', minutes: 4 },
        { from: 'a', to: 'c', minutes: 1 },
        { from: 'b', to: 'c', minutes: 7 },
        { from: 'c', to: 'a', minutes: 7 },
        { from: 'c', to: 'b', minutes: 3 },
      ],
    }
    const choices = [stop('a', 2), stop('b', 1), stop('c')]
    const greedy = greedySchedule(base, choices)
    expect(greedy.draft.items.map(({ id }) => id)).toEqual(['b', 'a', 'c', 'fixed'])
    expect(greedy.evaluation.totalTravel).toBe(5)

    const improved = greedyWithLocalSearch(base, choices)
    expect(improved.draft.items.map(({ id }) => id)).toEqual(['a', 'c', 'b', 'fixed'])
    expect(improved.evaluation.totalTravel).toBe(4)
    expect(improved.evaluation.rows[3]).toMatchObject({ id: 'fixed', starts: 690, ends: 720 })
    expect(improved.canApply).toBe(true)
    expect(improved.search).toMatchObject({ rounds: 1, stopped: 'no-improvement' })
    expect(greedyWithLocalSearch(base, [...choices].reverse())).toEqual(improved)
  })

  it('所有鄰近方案皆無改善時停止，保留找不到必去的診斷', () => {
    const closed = stop('closed')
    closed.required = true
    closed.item.opening = []
    const result = greedyWithLocalSearch(day, [closed, stop('a')])
    expect(result.draft.items.map(({ id }) => id)).toEqual(['a'])
    expect(result.search).toMatchObject({ rounds: 0, stopped: 'no-improvement' })
    expect(result.unplaced).toEqual([
      expect.objectContaining({ id: 'closed', required: true, reasons: ['closed'] }),
    ])
    expect(result.canApply).toBe(false)
  })

  it('必去修補優先於總票數，無法新增時可替換可選項目', () => {
    const optional = stop('optional', 12)
    const required = { ...stop('required'), required: true }
    const result = improveSchedule({ ...day, end: 570 }, [optional, required], [optional.item])
    expect(result.draft.items).toEqual([required.item])
    expect(result.search.changes).toEqual([
      { kind: 'repair', itemId: 'required', removedId: 'optional' },
    ])
    expect(result.canApply).toBe(true)
  })

  it('九組互不干涉的可改善路段最多只會接受八輪調整', () => {
    const candidates: ScheduleCandidate[] = []
    const overrides: DayDraft['overrides'] = []
    for (let group = 0; group < 9; group++) {
      const start = 40 + group * 100
      const first = stop(`a-${group}`)
      const second = stop(`b-${group}`)
      first.item.opening = [[start, start + 55]]
      second.item.opening = [[start, start + 55]]
      candidates.push(first, second)
      overrides.push({ from: first.item.id, to: second.item.id, minutes: 5 })
    }
    const plan = improveSchedule(
      { ...day, start: 0, end: 950, overrides },
      candidates,
      candidates.map(({ item }) => item),
    )
    expect(plan.search).toMatchObject({ rounds: 8, stopped: 'round-limit' })
    expect(plan.evaluation.totalTravel).toBe(5)
    expect(plan.canApply).toBe(true)
  })

  it('共用評分可在實際搜尋中採用替代目標並繼續遵守固定活動', () => {
    const a = stop('a')
    const b = stop('b')
    const base = { ...day, items: [bookend], overrides: [{ from: 'a', to: 'b', minutes: 5 }] }
    const seed = [b.item, a.item, bookend]
    const original = improveSchedule(base, [a, b], seed)
    expect(original.search.rounds).toBe(0)
    const weighted = improveSchedule(base, [a, b], seed, undefined, {
      score: (items, evaluation) => {
        expect(evaluation.canSave).toBe(true)
        return items[0].id === a.item.id ? 1 : 0
      },
    })
    expect(weighted.draft.items.map(({ id }) => id)).toEqual(['a', 'b', 'fixed'])
    expect(weighted.evaluation.totalTravel).toBe(5)
    expect(weighted.evaluation.rows[2].starts).toBe(690)
  })

  it('外部搜尋起點缺少固定活動時清楚拒絕，不讓鎖定項目消失', () => {
    const a = stop('a')
    expect(() => improveSchedule({ ...day, items: [bookend] }, [a], [a.item])).toThrow(
      '搜尋起點缺少固定項目',
    )
  })

  it('必去修補可在被替換項目的相鄰位置接上原行程', () => {
    const a = { ...stop('a'), required: true }
    const b = { ...stop('b'), required: true }
    const optional = stop('optional')
    const base = {
      ...day,
      end: 580,
      overrides: [
        { from: 'a', to: 'b', minutes: 1 },
        { from: 'optional', to: 'a', minutes: 1 },
      ],
    }
    const result = improveSchedule(base, [a, b, optional], [a.item, optional.item])
    expect(result.draft.items).toEqual([b.item, a.item])
    expect(result.search.changes).toEqual([
      { kind: 'repair', itemId: 'b', removedId: 'optional' },
    ])
    expect(result.canApply).toBe(true)
  })

  it('達到八輪時，可插入的必去應以搜尋未選入呈現', () => {
    const early = Array.from({ length: 8 }, (_, index) => ({
      ...stop(`early-${index}`),
      required: true,
    }))
    for (const candidate of early) candidate.item.opening = [[0, 280]]
    const late = { ...stop('late'), required: true }
    late.item.opening = [[800, 1000]]
    const plan = improveSchedule({ ...day, start: 0, end: 1000 }, [...early, late], [])
    expect(plan.search.stopped).toBe('round-limit')
    expect(plan.unplaced).toEqual([
      expect.objectContaining({ id: 'late', required: true, reasons: ['not-selected'] }),
    ])
    expect(plan.canApply).toBe(false)
  })

  it('不重新推算缺少開始時間的已完成行程', () => {
    const completed = { ...stop('finished').item, completed: true }
    const result = greedyWithLocalSearch({ ...day, items: [completed] }, [stop('a')])
    expect(result.draft.items).toContainEqual(completed)
    expect(result.canApply).toBe(false)
    expect(result.evaluation.issues).toContainEqual({
      code: 'invalid-item',
      itemId: 'finished',
      hard: true,
    })
  })
})
