import type { PlaceVote } from '../places/vote-store'
import { createScheduleEvaluator, runGreedySchedule } from './greedy-schedule'
import type { InsertionObjective, ScheduleCandidate, ScheduleDate } from './greedy-schedule'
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
}

const placeKey = (item: DayItem) => item.placeId ?? item.id

function compareUnits(a: bigint | null, b: bigint | null) {
  return a === null || b === null || a === b ? 0 : a > b ? 1 : -1
}

function fairObjectives(
  base: DayDraft,
  candidates: readonly ScheduleCandidate[],
  votes: readonly PlaceVote[],
  { weights = scheduleWeightPresets.balanced.weights, viewerId }: FairScheduleOptions,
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

  function displayScore(items: readonly DayItem[], evaluation: DayEvaluation) {
    const stats = measure(items).metrics
    return (
      effective.value * stats.value +
      effective.fairness * (stats.minimum ?? 0) -
      (effective.travel * evaluation.totalTravel) / available -
      (effective.wait * evaluation.totalWait) / available
    )
  }

  function score(items: readonly DayItem[], evaluation: DayEvaluation) {
    const { metrics, minimumUnits } = measure(items)
    const selected = BigInt(metrics.selected)
    const value = model.hasVotes
      ? selected * voteCount + BigInt(metrics.coveredVotes) * candidateCount
      : selected
    return (
      valueFactor * value +
      fairnessFactor * (minimumUnits ?? 0n) -
      travelFactor * BigInt(evaluation.totalTravel) -
      waitFactor * BigInt(evaluation.totalWait)
    )
  }

  function compareTies(
    a: { items: DayItem[]; evaluation: DayEvaluation },
    b: { items: DayItem[]; evaluation: DayEvaluation },
  ) {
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
  return { preferences, insertion, search }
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
) {
  const objective = fairObjectives(base, candidates, votes, options)
  const evaluate = createScheduleEvaluator(base, candidates, options.date)
  const greedy = runGreedySchedule(base, candidates, evaluate, objective.insertion)
  const result = runLocalSearch(base, candidates, greedy.draft.items, evaluate, objective.search)
  return {
    ...result,
    insertions: greedy.insertions,
    votesByItem: new Map(candidates.map(({ item, votes }) => [item.id, votes])),
    preferences: objective.preferences(result.draft.items),
  }
}
