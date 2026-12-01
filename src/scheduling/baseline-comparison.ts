import { createScheduleEvaluator, runGreedySchedule } from './greedy-schedule'
import type { ScheduleCandidate, ScheduleDate, ScheduleEvaluator } from './greedy-schedule'
import { describeUnplacedSchedule, runLocalSearch } from './local-search'
import type { DayDraft, DayEvaluation, DayItem } from './manual-day'
import { rescuePrefixIds } from './rescue-anchors'

export const baselineLabels = {
  manual: '人工原序',
  nearest: 'Nearest Neighbor',
  greedy: 'Greedy Insertion',
  local: 'Greedy Insertion + Local Search',
} as const
export type BaselineMethod = keyof typeof baselineLabels

function nearestSchedule(
  base: DayDraft,
  candidates: readonly ScheduleCandidate[],
  evaluate: ScheduleEvaluator,
) {
  let items = [...base.items]
  const prefix = rescuePrefixIds(base)
  let position = items.filter(({ id }) => prefix.has(id)).length
  const remaining = [...candidates].sort((a, b) => (a.item.id < b.item.id ? -1 : 1))
  // 在每一段固定活動之前，以實際有向交通分鐘選擇最近的可行下一站。
  while (remaining.length && position <= items.length) {
    let best: { candidate: ScheduleCandidate; items: DayItem[]; minutes: number } | undefined
    for (const candidate of remaining) {
      const trial = [...items]
      trial.splice(position, 0, candidate.item)
      const result = evaluate(trial)
      if (!result.canSave) continue
      const minutes = result.rows[position].travelMinutes
      if (
        !best ||
        Number(candidate.required) > Number(best.candidate.required) ||
        (candidate.required === best.candidate.required && minutes < best.minutes)
      )
        best = { candidate, items: trial, minutes }
    }
    if (best) {
      items = best.items
      remaining.splice(remaining.indexOf(best.candidate), 1)
    }
    position++
  }
  return items
}

export function scheduleMetrics(
  items: readonly DayItem[],
  evaluation: DayEvaluation,
  candidates: readonly ScheduleCandidate[],
) {
  const ids = new Set(items.map(({ id }) => id))
  const included = candidates.filter(({ item }) => ids.has(item.id))
  return {
    travel: evaluation.totalTravel,
    wait: evaluation.totalWait,
    visits: included.length,
    activities: items.length,
    required: included.filter(({ required }) => required).length,
    votes: included.reduce((sum, { votes }) => sum + votes, 0),
    highVotes: included.filter(({ votes }) => votes >= 2).length,
    conflicts: evaluation.issues.filter(({ hard }) => hard).length,
  }
}

export function compareBaselineSchedules(
  base: DayDraft,
  candidates: readonly ScheduleCandidate[],
  original: DayDraft,
  date?: ScheduleDate,
) {
  const evaluate = createScheduleEvaluator(base, candidates, date)
  const anchors = new Map(base.items.map((item) => [item.id, item]))
  const choices = new Map(candidates.map(({ item }) => [item.id, item]))
  const manual = original.items.flatMap((item) => {
    const anchor = anchors.get(item.id)
    if (anchor) return [anchor]
    const candidate = choices.get(item.id)
    return candidate ? [{ ...candidate, start: item.start }] : []
  })
  const greedy = runGreedySchedule(base, candidates, evaluate)
  const local = runLocalSearch(base, candidates, greedy.draft.items, evaluate)
  const arrangements = {
    manual,
    nearest: nearestSchedule(base, candidates, evaluate),
    greedy: greedy.draft.items,
    local: local.draft.items,
  }
  const originalMetrics = scheduleMetrics(manual, evaluate(manual), candidates)
  return (Object.keys(arrangements) as BaselineMethod[]).map((method) => {
    const items = arrangements[method]
    const evaluation = evaluate(items)
    const unplaced = describeUnplacedSchedule(candidates, { items, evaluation }, evaluate)
    const metrics = scheduleMetrics(items, evaluation, candidates)
    const delta = Object.fromEntries(
      Object.entries(metrics).map(([key, value]) => [
        key,
        value - originalMetrics[key as keyof typeof metrics],
      ]),
    ) as typeof metrics
    return {
      method,
      draft: { ...base, items },
      evaluation,
      unplaced,
      metrics,
      delta,
      canApply: evaluation.canSave && !unplaced.some(({ required }) => required),
    }
  })
}

export type BaselinePlan = ReturnType<typeof compareBaselineSchedules>[number]
