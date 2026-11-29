import type { PlaceVote } from '../places/vote-store'
import { createScheduleEvaluator, runGreedySchedule } from './greedy-schedule'
import type {
  InsertionObjective,
  ScheduleCandidate,
  ScheduleDate,
  ScheduleEvaluator,
} from './greedy-schedule'
import { compareStableItemOrder, runLocalSearch } from './local-search'
import type { SearchObjective } from './local-search'
import type { DayDraft, DayEvaluation, DayItem } from './manual-day'
import {
  commonMultiple,
  createPreferenceModel,
  exactWeightUnits,
  normalizedWeights,
  scheduleWeightPresets,
} from './schedule-preferences'
import type { ScheduleWeights } from './schedule-preferences'

interface FairScheduleOptions {
  weights?: ScheduleWeights
  date?: ScheduleDate
  viewerId?: string
  keepFirstStop?: boolean
  penalty?: {
    denominator: bigint
    numerator: (items: readonly DayItem[], evaluation: DayEvaluation) => bigint
  }
}

interface FairPlanSlice {
  items: readonly DayItem[]
  evaluation: DayEvaluation
}

function findFeasiblePair(
  anchors: DayItem[],
  candidates: readonly ScheduleCandidate[],
  evaluate: ScheduleEvaluator,
  compare: (a: FairPlanSlice, b: FairPlanSlice) => number,
) {
  const choices = candidates
    .filter(({ item }) => item.kind === 'visit' && !item.completed)
    .sort((a, b) => (a.item.id === b.item.id ? 0 : a.item.id < b.item.id ? -1 : 1))
  // 涵蓋常用的 20 個候選及 4 個固定項目，限制大型日程的額外搜尋量。
  let remainingTrials = 6_000
  let best: { items: DayItem[]; evaluation: DayEvaluation; required: number } | undefined
  for (const first of choices) {
    for (const second of choices) {
      if (first === second) continue
      for (let from = 0; from <= anchors.length; from++) {
        const withFirst = [...anchors]
        withFirst.splice(from, 0, first.item)
        for (let to = from + 1; to <= withFirst.length; to++) {
          if (remainingTrials-- === 0) return best?.items
          const items = [...withFirst]
          items.splice(to, 0, second.item)
          const evaluation = evaluate(items)
          if (!evaluation.canSave) continue
          const required = Number(first.required) + Number(second.required)
          const trial = { items, evaluation, required }
          if (
            !best ||
            required > best.required ||
            (required === best.required && compare(trial, best) < 0)
          )
            best = trial
        }
      }
    }
  }
  return best?.items
}

const placeKey = (item: DayItem) => item.placeId ?? item.id

function compareUnits(a: bigint | null, b: bigint | null) {
  return a === null || b === null || a === b ? 0 : a > b ? 1 : -1
}

function fairObjectives(
  base: DayDraft,
  candidates: readonly ScheduleCandidate[],
  votes: readonly PlaceVote[],
  {
    weights = scheduleWeightPresets.balanced.weights,
    viewerId,
    keepFirstStop,
    penalty,
  }: FairScheduleOptions,
) {
  const available = base.end - base.start
  if (!Number.isSafeInteger(available) || available <= 0)
    throw new Error('請設定正數的當日可用時間。')

  const candidatePlaces = new Map(candidates.map(({ item }) => [item.id, placeKey(item)]))
  const model = createPreferenceModel(candidatePlaces.values(), votes)
  const effective = normalizedWeights(weights, model.hasVotes)
  const units = exactWeightUnits(weights, model.hasVotes)
  const candidateCount = BigInt(Math.max(1, model.candidateCount))
  const voteCount = BigInt(model.totalVotes)
  const valueDenominator = model.hasVotes ? 2n * candidateCount * voteCount : candidateCount
  const denominator = commonMultiple(
    commonMultiple(valueDenominator, model.ratioScale),
    BigInt(available),
  )
  const valueFactor = units.value * (denominator / valueDenominator)
  const fairnessFactor = units.fairness * (denominator / model.ratioScale)
  const travelFactor = units.travel * (denominator / BigInt(available))
  const waitFactor = units.wait * (denominator / BigInt(available))
  const weightTotal = units.value + units.fairness + units.travel + units.wait
  const cache = new WeakMap<readonly DayItem[], ReturnType<typeof model.measure>>()

  function measure(items: readonly DayItem[]) {
    const cached = cache.get(items)
    if (cached) return cached
    const places = items.flatMap((item) => item.placeId ?? candidatePlaces.get(item.id) ?? [])
    const stats = model.measure(places, viewerId)
    cache.set(items, stats)
    return stats
  }

  const preferences = (items: readonly DayItem[]) => measure(items).metrics

  function dimensions({ items, evaluation }: FairPlanSlice) {
    const { metrics, minimumUnits } = measure(items)
    const selected = BigInt(metrics.selected)
    const value = model.hasVotes
      ? selected * voteCount + BigInt(metrics.coveredVotes) * candidateCount
      : selected
    return {
      value,
      minimum: minimumUnits,
      travel: evaluation.totalTravel,
      wait: evaluation.totalWait,
    }
  }

  function displayScore(items: readonly DayItem[], evaluation: DayEvaluation) {
    const stats = measure(items).metrics
    const value =
      effective.value * stats.value +
      effective.fairness * (stats.minimum ?? 0) -
      (effective.travel * evaluation.totalTravel) / available -
      (effective.wait * evaluation.totalWait) / available
    return penalty
      ? value - Number(penalty.numerator(items, evaluation)) / Number(penalty.denominator)
      : value
  }

  function score(items: readonly DayItem[], evaluation: DayEvaluation) {
    const { value, minimum, travel, wait } = dimensions({ items, evaluation })
    const ranked =
      valueFactor * value +
      fairnessFactor * (minimum ?? 0n) -
      travelFactor * BigInt(travel) -
      waitFactor * BigInt(wait)
    return penalty
      ? ranked * penalty.denominator -
          penalty.numerator(items, evaluation) * denominator * weightTotal
      : ranked
  }

  function compareTies(a: FairPlanSlice, b: FairPlanSlice) {
    const left = measure(a.items)
    const right = measure(b.items)
    return (
      compareUnits(left.minimumUnits, right.minimumUnits) ||
      compareUnits(left.combinedUnits, right.combinedUnits) ||
      b.evaluation.totalTravel - a.evaluation.totalTravel ||
      b.evaluation.totalWait - a.evaluation.totalWait ||
      left.metrics.coveredVotes - right.metrics.coveredVotes ||
      compareStableItemOrder(a.items, b.items)
    )
  }

  const insertion: InsertionObjective = {
    needsFirstStop: keepFirstStop
      ? (items) => !items.some(({ id }) => candidatePlaces.has(id))
      : undefined,
    score: (trial, current) => {
      const before = current.evaluation.canSave ? score(current.items, current.evaluation) : 0n
      const shownBefore = current.evaluation.canSave
        ? displayScore(current.items, current.evaluation)
        : 0
      return {
        exactScore: score(trial.items, trial.evaluation) - before,
        score: displayScore(trial.items, trial.evaluation) - shownBefore,
      }
    },
    compare: (a, b) => {
      const preferred = compareUnits(b.exactScore ?? 0n, a.exactScore ?? 0n) || compareTies(b, a)
      if (preferred) return preferred
      if (a.candidate.item.id !== b.candidate.item.id) {
        return a.candidate.item.id < b.candidate.item.id ? -1 : 1
      }
      return a.position - b.position
    },
  }
  const search: SearchObjective = {
    score,
    compareTies,
    insertion,
    compareOptionalReplacements: true,
  }
  function comparePlans(a: FairPlanSlice, b: FairPlanSlice) {
    return (
      compareUnits(score(b.items, b.evaluation), score(a.items, a.evaluation)) ||
      compareTies(b, a)
    )
  }

  return { preferences, insertion, search, dimensions, comparePlans }
}

export function createFairScheduleRanking(
  base: DayDraft,
  candidates: readonly ScheduleCandidate[],
  votes: readonly PlaceVote[],
  options: FairScheduleOptions = {},
) {
  const { dimensions, comparePlans, insertion } = fairObjectives(base, candidates, votes, options)
  return { dimensions, comparePlans, insertion }
}

export function greedyFairSchedule(
  base: DayDraft,
  candidates: readonly ScheduleCandidate[],
  votes: readonly PlaceVote[],
  options: FairScheduleOptions = {},
) {
  const objective = fairObjectives(base, candidates, votes, options)
  const evaluate = createScheduleEvaluator(base, candidates, options.date)
  const result = runGreedySchedule(base, candidates, evaluate, objective.insertion)
  return { ...result, preferences: objective.preferences(result.draft.items) }
}

export function improveFairSchedule(
  base: DayDraft,
  candidates: readonly ScheduleCandidate[],
  votes: readonly PlaceVote[],
  seed: DayItem[],
  options: FairScheduleOptions = {},
) {
  const objective = fairObjectives(base, candidates, votes, options)
  const evaluate = createScheduleEvaluator(base, candidates, options.date)
  const result = runLocalSearch(base, candidates, seed, evaluate, objective.search)
  return { ...result, preferences: objective.preferences(result.draft.items) }
}

export function fairSchedule(
  base: DayDraft,
  candidates: readonly ScheduleCandidate[],
  votes: readonly PlaceVote[],
  options: FairScheduleOptions = {},
  evaluate: ScheduleEvaluator = createScheduleEvaluator(base, candidates, options.date),
) {
  const objective = fairObjectives(base, candidates, votes, options)
  let greedy = runGreedySchedule(base, candidates, evaluate, objective.insertion)
  if (objective.insertion.needsFirstStop?.(greedy.draft.items)) {
    const seed = findFeasiblePair(base.items, candidates, evaluate, objective.comparePlans)
    if (seed) greedy = runGreedySchedule(base, candidates, evaluate, objective.insertion, seed)
  }
  const result = runLocalSearch(base, candidates, greedy.draft.items, evaluate, objective.search)
  return {
    ...result,
    insertions: greedy.insertions,
    votesByItem: new Map(candidates.map(({ item, votes }) => [item.id, votes])),
    preferences: objective.preferences(result.draft.items),
  }
}
