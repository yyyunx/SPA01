import {
  baselineScoreUnits,
  createScheduleEvaluator,
  findBestScheduleInsertion,
  hasPositiveInsertion,
  runGreedySchedule,
} from './greedy-schedule'
import type {
  InsertionObjective,
  ScheduleCandidate,
  ScheduleDate,
  ScheduleEvaluator,
} from './greedy-schedule'
import type { DayDraft, DayEvaluation, DayItem, ScheduleIssue } from './manual-day'

const maxSearchRounds = 8

type SearchChange =
  | { kind: 'relocate'; itemId: string }
  | { kind: 'swap'; itemId: string; otherId: string }
  | { kind: 'replace'; itemId: string; removedId: string }
  | { kind: 'repair'; itemId: string; removedId?: string }

interface Arrangement {
  items: DayItem[]
  evaluation: DayEvaluation
  required: number
  score: number | bigint
}

interface SearchStep extends Arrangement {
  change: SearchChange
}

export interface SearchObjective {
  score: (items: readonly DayItem[], evaluation: DayEvaluation) => number | bigint
  compareTies?: (a: Readonly<Arrangement>, b: Readonly<Arrangement>) => number
  compareOptionalReplacements?: boolean
  insertion?: InsertionObjective
}

function compareArrangement(a: Arrangement, b: Arrangement) {
  return a.required - b.required || (a.score === b.score ? 0 : a.score > b.score ? 1 : -1)
}

export function compareStableItemOrder(a: readonly DayItem[], b: readonly DayItem[]) {
  for (let index = 0; index < Math.min(a.length, b.length); index++) {
    if (a[index].id !== b[index].id) return a[index].id < b[index].id ? 1 : -1
  }
  return b.length - a.length
}

export function improveSchedule(
  base: DayDraft,
  candidates: readonly ScheduleCandidate[],
  seed: DayItem[],
  date?: ScheduleDate,
  objective?: SearchObjective,
) {
  return runLocalSearch(
    base,
    candidates,
    seed,
    createScheduleEvaluator(base, candidates, date),
    objective,
  )
}

export function runLocalSearch(
  base: DayDraft,
  candidates: readonly ScheduleCandidate[],
  seed: DayItem[],
  evaluate: ScheduleEvaluator,
  objective?: SearchObjective,
) {
  const choices = new Map(candidates.map((candidate) => [candidate.item.id, candidate]))
  const anchors = new Map(base.items.map((item) => [item.id, item]))
  const anchoredSeed = seed.filter((item) => anchors.has(item.id))
  if (
    anchoredSeed.length !== base.items.length ||
    anchoredSeed.some((item, index) => item.id !== base.items[index].id)
  ) {
    throw new Error('搜尋起點缺少固定項目或變更了其順序。')
  }
  const canonicalSeed = seed.map(({ id }) => {
    const item = anchors.get(id) ?? choices.get(id)?.item
    if (!item) throw new Error('搜尋起點包含未知項目。')
    return item
  })

  function preference(a: Arrangement, b: Arrangement) {
    return compareArrangement(a, b) || (objective?.compareTies?.(a, b) ?? 0)
  }

  function assess(items: DayItem[]): Arrangement {
    const evaluation = evaluate(items)
    let visits = 0
    let votes = 0
    let required = 0
    for (const item of items) {
      const choice = choices.get(item.id)
      if (!choice) continue
      visits++
      votes += choice.votes
      if (choice.required) required++
    }
    const score = evaluation.canSave
      ? (objective?.score(items, evaluation) ??
        baselineScoreUnits(visits, votes, evaluation.totalTravel, evaluation.totalWait))
      : Number.NEGATIVE_INFINITY
    return { items, evaluation, required, score }
  }

  let current = assess(canonicalSeed)
  const changes: SearchChange[] = []
  while (changes.length < maxSearchRounds) {
    const items = current.items
    const activeIds = new Set(items.map(({ id }) => id))
    const unused = candidates.filter(({ item }) => !activeIds.has(item.id))
    const missing = unused.filter(({ required }) => required)
    const replacements = objective?.compareOptionalReplacements ? unused : missing
    let best: SearchStep | undefined
    function inspect(next: DayItem[], change: SearchChange) {
      const trial = assess(next)
      if (
        !trial.evaluation.canSave ||
        (current.evaluation.canSave && preference(trial, current) <= 0)
      )
        return
      const ordering = best ? preference(trial, best) : 1
      if (
        !best ||
        ordering > 0 ||
        (ordering === 0 && compareStableItemOrder(trial.items, best.items) > 0)
      ) {
        best = { ...trial, change }
      }
    }

    for (const [index, item] of items.entries()) {
      const choice = choices.get(item.id)
      if (!choice || item.kind === 'fixed' || item.completed) continue
      const remaining = items.filter((_, position) => position !== index)
      for (let position = 0; position < items.length; position++) {
        if (position === index) continue
        const next = [...remaining]
        next.splice(position, 0, item)
        inspect(next, { kind: 'relocate', itemId: item.id })
      }
      for (let position = index + 1; position < items.length; position++) {
        const other = items[position]
        if (!choices.has(other.id) || other.kind === 'fixed' || other.completed) continue
        const next = [...items]
        next[index] = other
        next[position] = item
        inspect(next, { kind: 'swap', itemId: item.id, otherId: other.id })
      }
      if (!choice.required) {
        for (const candidate of replacements) {
          for (
            let position = Math.max(0, index - 1);
            position <= Math.min(remaining.length, index + 1);
            position++
          ) {
            const next = [...remaining]
            next.splice(position, 0, candidate.item)
            inspect(next, {
              kind: candidate.required ? 'repair' : 'replace',
              itemId: candidate.item.id,
              removedId: item.id,
            })
          }
        }
      }
    }
    for (const candidate of missing) {
      for (let position = 0; position <= items.length; position++) {
        const next = [...items]
        next.splice(position, 0, candidate.item)
        inspect(next, { kind: 'repair', itemId: candidate.item.id })
      }
    }
    if (!best) break
    current = best
    changes.push(best.change)
  }

  const unplaced = describeUnplacedSchedule(candidates, current, evaluate, objective?.insertion)
  return {
    draft: { ...base, items: current.items },
    evaluation: current.evaluation,
    unplaced,
    canApply: current.evaluation.canSave && !unplaced.some(({ required }) => required),
    search: {
      rounds: changes.length,
      stopped:
        changes.length === maxSearchRounds
          ? ('round-limit' as const)
          : ('no-improvement' as const),
      changes,
    },
  }
}

export function describeUnplacedSchedule(
  candidates: readonly ScheduleCandidate[],
  current: Pick<Arrangement, 'items' | 'evaluation'>,
  evaluate: ScheduleEvaluator,
  insertion?: InsertionObjective,
) {
  const finalIds = new Set(current.items.map(({ id }) => id))
  return [...candidates]
    .sort((a, b) => (a.item.id === b.item.id ? 0 : a.item.id < b.item.id ? -1 : 1))
    .filter(({ item }) => !finalIds.has(item.id))
    .map((candidate) => {
      const { failures, winner } = findBestScheduleInsertion(
        candidate,
        current,
        evaluate,
        insertion?.score,
        insertion?.compare,
      )
      const reasons: (ScheduleIssue['code'] | 'low-score' | 'not-selected')[] = winner
        ? [candidate.required || hasPositiveInsertion(winner) ? 'not-selected' : 'low-score']
        : [...failures.keys()]
      return {
        id: candidate.item.id,
        name: candidate.item.name,
        required: candidate.required,
        reasons,
        details: winner ? [] : [...failures.values()],
      }
    })
}

export function greedyWithLocalSearch(
  base: DayDraft,
  candidates: readonly ScheduleCandidate[],
  date?: ScheduleDate,
) {
  const evaluate = createScheduleEvaluator(base, candidates, date)
  const baseline = runGreedySchedule(base, candidates, evaluate)
  return {
    ...runLocalSearch(base, candidates, baseline.draft.items, evaluate),
    insertions: baseline.insertions,
    votesByItem: new Map(candidates.map(({ item, votes }) => [item.id, votes])),
  }
}
