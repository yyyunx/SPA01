import type { PlaceVote } from '../places/vote-store'
import { createFairScheduleRanking, fairSchedule } from './fair-schedule'
import { createScheduleEvaluator } from './greedy-schedule'
import type { ScheduleCandidate, ScheduleDate } from './greedy-schedule'
import { describeUnplacedSchedule } from './local-search'
import type { DayDraft } from './manual-day'
import { scheduleWeightPresets } from './schedule-preferences'

export type SchedulePreset = keyof typeof scheduleWeightPresets
const presets = Object.keys(scheduleWeightPresets) as SchedulePreset[]

interface ComparablePlan {
  key: string
  value: bigint
  minimum: bigint | null
  travel: number
  wait: number
}

function dominates(a: ComparablePlan, b: ComparablePlan) {
  const fairness =
    a.minimum === null || b.minimum === null
      ? 0
      : a.minimum === b.minimum
        ? 0
        : a.minimum > b.minimum
          ? 1
          : -1
  return (
    a.value >= b.value &&
    fairness >= 0 &&
    a.travel <= b.travel &&
    a.wait <= b.wait &&
    (a.value > b.value || fairness > 0 || a.travel < b.travel || a.wait < b.wait)
  )
}

export function nonDominatedPlans<T extends ComparablePlan>(plans: readonly T[]) {
  const distinct = new Map<string, T>()
  for (const plan of plans) if (!distinct.has(plan.key)) distinct.set(plan.key, plan)
  const unique = [...distinct.values()]
  return unique.filter((plan) => !unique.some((other) => dominates(other, plan)))
}

type FairPlan = ReturnType<typeof fairSchedule>

function compareSlice(plan: FairPlan) {
  return { items: plan.draft.items, evaluation: plan.evaluation }
}

export function compareFairSchedules(
  base: DayDraft,
  candidates: readonly ScheduleCandidate[],
  votes: readonly PlaceVote[],
  options: { date?: ScheduleDate; viewerId?: string } = {},
) {
  const evaluate = createScheduleEvaluator(base, candidates, options.date)
  const assess = createFairScheduleRanking(base, candidates, votes, options)
  const adjustable = new Set(candidates.map(({ item }) => item.id))
  const searches = presets.map((preset) => ({
    preset,
    plan: fairSchedule(
      base,
      candidates,
      votes,
      {
        ...options,
        weights: scheduleWeightPresets[preset].weights,
        keepFirstStop: preset === 'lessTravel',
      },
      evaluate,
    ),
  }))
  const complete = searches
    .filter(({ plan }) => plan.canApply)
    .map(({ preset, plan }) => ({
      sourcePreset: preset,
      ...assess.dimensions(compareSlice(plan)),
      key: JSON.stringify(
        plan.evaluation.rows.map(({ itemId, starts, ends }) => [itemId, starts, ends]),
      ),
      hasAdjustableStop: plan.draft.items.some(
        (item) => adjustable.has(item.id) && !item.completed && item.kind === 'visit',
      ),
      plan,
    }))
  const candidatesOnFront = nonDominatedPlans(complete)
  const foundAdjustable = complete.some(({ hasAdjustableStop }) => hasAdjustableStop)
  const selected = new Set<string>()
  const plans = []
  for (const preset of presets) {
    const rank = createFairScheduleRanking(base, candidates, votes, {
      ...options,
      weights: scheduleWeightPresets[preset].weights,
    })
    const remaining = candidatesOnFront.filter(
      ({ key, hasAdjustableStop }) =>
        !selected.has(key) && (preset !== 'lessTravel' || !foundAdjustable || hasAdjustableStop),
    )
    remaining.sort((a, b) => rank.comparePlans(compareSlice(a.plan), compareSlice(b.plan)))
    const winner = remaining[0]
    if (winner) {
      selected.add(winner.key)
      const plan =
        winner.sourcePreset === preset
          ? winner.plan
          : {
              ...winner.plan,
              insertions: [],
              unplaced: describeUnplacedSchedule(
                candidates,
                compareSlice(winner.plan),
                evaluate,
                rank.insertion,
              ),
            }
      plans.push({ preset, plan })
    }
  }

  const diagnostic = plans.length
    ? null
    : searches
        .map(({ plan }) => plan)
        .sort(
          (a, b) =>
            a.unplaced.filter(({ required }) => required).length -
              b.unplaced.filter(({ required }) => required).length ||
            a.evaluation.issues.filter(({ hard }) => hard).length -
              b.evaluation.issues.filter(({ hard }) => hard).length,
        )[0]
  return { plans, diagnostic }
}
