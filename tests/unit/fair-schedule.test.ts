import { describe, expect, it } from 'vitest'
import {
  fairSchedule,
  greedyFairSchedule,
  improveFairSchedule,
} from '../../src/scheduling/fair-schedule'
import { greedySchedule } from '../../src/scheduling/greedy-schedule'
import type { ScheduleCandidate } from '../../src/scheduling/greedy-schedule'
import type { DayDraft } from '../../src/scheduling/manual-day'
import {
  createPreferenceModel,
  normalizedWeights,
  scheduleWeightPresets,
} from '../../src/scheduling/schedule-preferences'

const point = { lat: 23, lng: 120 }
const day: DayDraft = {
  start: 540,
  end: 580,
  mode: 'walking',
  origin: null,
  destination: null,
  items: [],
  overrides: [],
}
const votes = [
  ...['旅伴一', '旅伴二', '旅伴三'].flatMap((voterId) =>
    ['a', 'b'].map((placeId) => ({ voterId, placeId })),
  ),
  { voterId: '旅伴四', placeId: 'c' },
]
const candidates: ScheduleCandidate[] = ['a', 'b', 'c'].map((id) => ({
  item: {
    id,
    name: id,
    placeId: id,
    kind: 'visit',
    location: point,
    minutes: 20,
    opening: null,
    start: null,
  },
  votes: id === 'c' ? 1 : 3,
  required: false,
}))

describe('偏好滿足率及團體排程', () => {
  it('候選、景點與逐票皆去重，只在有候選票的旅伴間算最低與平均', () => {
    const model = createPreferenceModel(
      ['a', 'a', 'b', 'c'],
      [
        { voterId: '一', placeId: 'a' },
        { voterId: '一', placeId: 'a' },
        { voterId: '一', placeId: 'b' },
        { voterId: '二', placeId: 'c' },
        { voterId: '三', placeId: 'outside' },
      ],
    )
    expect(model.metrics(['a', 'a', 'outside'], '一')).toMatchObject({
      minimum: 0,
      average: 0.25,
      own: 0.5,
      candidates: 3,
      selected: 1,
      coveredVotes: 1,
      totalVotes: 3,
    })
    expect(model.metrics(['a'], '三').own).toBeNull()
  })

  it('全團零票時保留無資料，移除公平性後重正規化每組權重', () => {
    const model = createPreferenceModel(['a', 'b'], [])
    expect(model.metrics(['a'], '自己')).toMatchObject({
      minimum: null,
      average: null,
      own: null,
      value: 0.5,
    })
    const balanced = normalizedWeights(scheduleWeightPresets.balanced.weights, false)
    expect(balanced.fairness).toBe(0)
    expect(balanced.value).toBeCloseTo(0.25 / 0.45)
    expect(balanced.travel).toBeCloseTo(0.15 / 0.45)
    expect(balanced.wait).toBeCloseTo(0.05 / 0.45)
    for (const { weights } of Object.values(scheduleWeightPresets)) {
      expect(
        Object.values(normalizedWeights(weights, false)).reduce(
          (total, weight) => total + weight,
          0,
        ),
      ).toBeCloseTo(1)
    }
  })

  it('與同輸入純 Greedy 對照，最低滿足率可改變第二站的插入', () => {
    const baseline = greedySchedule(day, candidates)
    expect(new Set(baseline.draft.items.map(({ id }) => id))).toEqual(new Set(['a', 'b']))
    const fair = greedyFairSchedule(day, candidates, votes)
    expect(new Set(fair.draft.items.map(({ id }) => id))).toEqual(new Set(['a', 'c']))
    expect(fair.evaluation.canSave).toBe(true)
    expect(fair.preferences).toMatchObject({ minimum: 0.5, average: 0.625, coveredVotes: 4 })
    expect(greedyFairSchedule(day, [...candidates].reverse(), [...votes].reverse())).toEqual(fair)
  })

  it('分數與最低值相同時，平均偏好滿足率優先於穩定 ID', () => {
    const choices = candidates.map((candidate) => ({ ...candidate, votes: 1 }))
    const ballots = [
      { voterId: '多人偏好', placeId: 'a' },
      { voterId: '多人偏好', placeId: 'c' },
      { voterId: '單一偏好', placeId: 'b' },
    ]
    const fair = greedyFairSchedule({ ...day, end: 560 }, choices, ballots, {
      weights: { value: 1, fairness: 0, travel: 0, wait: 0 },
    })
    expect(fair.draft.items.map(({ id }) => id)).toEqual(['b'])
    expect(fair.preferences).toMatchObject({ minimum: 0, average: 0.5 })
  })

  it('Local Search 實際以少數旅伴的景點換掉純 Greedy 的一站，維持同一硬限制', () => {
    const baseline = greedySchedule(day, candidates)
    const valueOnly = { weights: { value: 1, fairness: 0, travel: 0, wait: 0 } }
    const sameInsertion = greedyFairSchedule(day, candidates, votes, valueOnly)
    expect(new Set(sameInsertion.draft.items.map(({ id }) => id))).toEqual(new Set(['a', 'b']))
    const sameNeighborhood = improveFairSchedule(
      day,
      candidates,
      votes,
      baseline.draft.items,
      valueOnly,
    )
    expect(new Set(sameNeighborhood.draft.items.map(({ id }) => id))).toEqual(new Set(['a', 'b']))
    const fair = improveFairSchedule(day, candidates, votes, baseline.draft.items)
    expect(new Set(fair.draft.items.map(({ id }) => id))).toEqual(new Set(['a', 'c']))
    expect(fair.search.rounds).toBeGreaterThan(0)
    expect(fair.evaluation.finish).toBe(580)
    expect(fair.preferences.minimum).toBe(0.5)
  })

  it('所有指標同分時，插入及局部搜尋都依固定 ID 順序', () => {
    const choices = candidates.slice(0, 2).map((candidate) => ({ ...candidate, votes: 0 }))
    const first = greedyFairSchedule(day, [...choices].reverse(), [])
    expect(first.draft.items.map(({ id }) => id)).toEqual(['a', 'b'])
    const local = improveFairSchedule(day, choices, [], [choices[1].item, choices[0].item])
    expect(local.draft.items.map(({ id }) => id)).toEqual(['a', 'b'])
  })

  it('J 理論同分時使用核准的決勝，避免浮點讓交通或平均順位錯位', () => {
    const choices = candidates.slice(0, 2).map((candidate, index) => ({
      ...candidate,
      votes: 1,
      item: {
        ...candidate.item,
        opening: [[index === 0 ? 545 : 543, 566]] as [number, number][],
      },
    }))
    const base = {
      ...day,
      end: 566,
      origin: { name: '出發', location: point },
      overrides: [{ from: 'origin', to: 'b', minutes: 1 }],
    }
    const ballots = [
      { voterId: '本人', placeId: 'a' },
      { voterId: '本人', placeId: 'b' },
    ]
    expect(greedyFairSchedule(base, choices, ballots).draft.items.map(({ id }) => id)).toEqual([
      'a',
    ])
    expect(
      improveFairSchedule(base, choices, ballots, [choices[1].item]).draft.items.map(
        ({ id }) => id,
      ),
    ).toEqual(['a'])

    const waitChoices = choices.map((candidate, index) => ({
      ...candidate,
      votes: index === 0 ? 2 : 1,
      item: {
        ...candidate.item,
        minutes: index === 0 ? 14 : 16,
        opening: [[index === 0 ? 556 : 541, 570]] as [number, number][],
      },
    }))
    const avgBallots = ['a', 'a', 'b'].map((placeId, index) => ({
      voterId: String(index),
      placeId,
    }))
    const tiedAverage = {
      ...base,
      end: 570,
      overrides: [{ from: 'origin', to: 'a', minutes: 5 }],
    }
    expect(greedyFairSchedule(tiedAverage, waitChoices, avgBallots).draft.items[0].id).toBe('a')
  })

  it('無收藏關聯的固定活動即使 ID 同名，也不會替休館景點獲得票數', () => {
    const fixed = {
      ...candidates[0].item,
      id: 'museum',
      kind: 'fixed' as const,
      placeId: null,
      start: 540,
    }
    const museum = {
      ...candidates[0],
      votes: 1,
      item: { ...candidates[0].item, id: 'draft-museum', placeId: 'museum', opening: [] },
    }
    const result = fairSchedule(
      { ...day, items: [fixed] },
      [museum],
      [{ voterId: '本人', placeId: 'museum' }],
      { viewerId: '本人' },
    )
    expect(result.preferences).toMatchObject({ coveredVotes: 0, minimum: 0, average: 0, own: 0 })
  })

  it('正式公平排程會在自己的 Greedy 起始方案上進一步提升最低滿足率', () => {
    const ballots = [
      ['b', 'c', 'd'],
      ['a', 'c'],
      ['a', 'b'],
    ].flatMap((group, index) => group.map((placeId) => ({ voterId: String(index), placeId })))
    const sized = [
      ...candidates,
      { ...candidates[2], item: { ...candidates[2].item, id: 'd', placeId: 'd' } },
    ].map((candidate) => ({
      ...candidate,
      votes: ballots.filter(({ placeId }) => placeId === candidate.item.placeId).length,
    }))
    expect(greedyFairSchedule(day, sized, ballots).preferences.minimum).toBeCloseTo(1 / 3)
    const result = fairSchedule(day, sized, ballots)
    expect(result.preferences.minimum).toBe(0.5)
    expect(result.search.rounds).toBeGreaterThan(0)
  })

  it('以相同分母表示數學上相同的平均比率，保留穩定 ID', () => {
    const unavailable = Array.from({ length: 5 }, (_, index) => `closed-${index}`)
    const choices = [
      ...candidates.slice(0, 2).map((candidate) => ({ ...candidate, votes: 3 })),
      ...unavailable.map((id) => ({
        ...candidates[2],
        item: { ...candidates[2].item, id, placeId: id, opening: [] },
      })),
    ]
    const groups = [
      ['a', ...unavailable.slice(0, 1)],
      ['a', ...unavailable.slice(0, 2)],
      ['a', ...unavailable],
      ...Array.from({ length: 3 }, () => ['b', ...unavailable.slice(0, 2)]),
      [unavailable[0]],
      [unavailable[0]],
    ]
    const ballots = groups.flatMap((group, index) =>
      group.map((placeId) => ({ voterId: String(index), placeId })),
    )
    const window = { ...day, end: 560 }
    expect(greedyFairSchedule(window, choices, ballots).draft.items.map(({ id }) => id)).toEqual([
      'a',
    ])
    expect(
      improveFairSchedule(window, choices, ballots, [choices[1].item]).draft.items[0].id,
    ).toBe('a')
  })

  it('休館仍是硬限制，投給休館候選的票留在團體偏好分母', () => {
    const closed = candidates.map((candidate) =>
      candidate.item.id === 'c'
        ? { ...candidate, item: { ...candidate.item, opening: [] as [] } }
        : candidate,
    )
    const fair = greedyFairSchedule(day, closed, votes)
    expect(fair.draft.items.some(({ id }) => id === 'c')).toBe(false)
    expect(fair.unplaced.find(({ id }) => id === 'c')?.reasons).toContain('closed')
    expect(fair.preferences).toMatchObject({ minimum: 0, totalVotes: 7, coveredVotes: 6 })
  })
})
