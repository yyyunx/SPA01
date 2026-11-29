import { createItineraryTimeZoneCheck } from './itinerary-timezone'
import { destinationId, evaluateDay, originId, resolveTravel } from './manual-day'
import type { DayDraft, DayEvaluation, DayItem, DayTravel, ScheduleIssue } from './manual-day'

export const scheduleCandidateLimit = 20

export interface ScheduleCandidate {
  item: DayItem
  votes: number
  required: boolean
}

export interface ScheduleDate {
  day: number
  timeZone: string
}

export interface ScheduleInsertion {
  candidate: ScheduleCandidate
  items: DayItem[]
  evaluation: DayEvaluation
  position: number
  travelChange: number
  waitChange: number
  score: number
  starts: number
}

const compareId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

export function compareScheduleInsertions(a: ScheduleInsertion, b: ScheduleInsertion) {
  return (
    b.score - a.score ||
    a.travelChange - b.travelChange ||
    a.waitChange - b.waitChange ||
    b.candidate.votes - a.candidate.votes ||
    a.starts - b.starts ||
    compareId(a.candidate.item.id, b.candidate.item.id) ||
    a.position - b.position
  )
}

type Evaluator = (items: DayItem[]) => DayEvaluation
type DraftSchedule = Pick<ScheduleInsertion, 'items' | 'evaluation'>
type ScoreInsertion = (trial: Omit<ScheduleInsertion, 'score'>, current: DraftSchedule) => number

const originalScore: ScoreInsertion = ({ candidate, travelChange, waitChange }) =>
  // 先以整數計算等價公式，再還原分數以避免同分的浮點誤差。
  (200 + 100 * candidate.votes - 5 * travelChange - 2 * waitChange) / 20

export function findBestScheduleInsertion(
  candidate: ScheduleCandidate,
  current: DraftSchedule,
  evaluate: Evaluator,
  score: ScoreInsertion = originalScore,
  compare = compareScheduleInsertions,
) {
  let winner: ScheduleInsertion | undefined
  const failures = new Map<ScheduleIssue['code'], ScheduleIssue>()
  for (let position = 0; position <= current.items.length; position++) {
    const items = [...current.items]
    items.splice(position, 0, candidate.item)
    const evaluation = evaluate(items)
    if (!evaluation.canSave) {
      for (const issue of evaluation.issues) {
        if (issue.hard && !failures.has(issue.code)) failures.set(issue.code, issue)
      }
      continue
    }
    const trial = {
      candidate,
      items,
      evaluation,
      position,
      travelChange: evaluation.totalTravel - current.evaluation.totalTravel,
      waitChange: evaluation.totalWait - current.evaluation.totalWait,
      starts: evaluation.rows[position].starts,
    }
    const ranked = { ...trial, score: score(trial, current) }
    if (!winner || compare(ranked, winner) < 0) winner = ranked
  }
  return { winner, failures }
}

function orderedTravel(day: DayDraft, candidates: readonly ScheduleCandidate[]): DayTravel {
  const points = [
    { id: originId, point: day.origin },
    ...[...day.items, ...candidates.map(({ item }) => item)].map((item) => ({
      id: item.id,
      point: item,
    })),
    { id: destinationId, point: day.destination },
  ]
  const matrix = new Map(
    points.map(({ id, point }) => [
      id,
      new Map(
        points.map((stop) => [
          stop.id,
          resolveTravel(point, stop.point, day.mode, day.overrides, id, stop.id),
        ]),
      ),
    ]),
  )
  return (from, to, fromId, toId) =>
    matrix.get(fromId)?.get(toId) ??
    resolveTravel(from, to, day.mode, day.overrides, fromId, toId)
}

export function createScheduleEvaluator(
  base: DayDraft,
  candidates: readonly ScheduleCandidate[],
  date?: ScheduleDate,
) {
  if (candidates.length > scheduleCandidateLimit)
    throw new RangeError('單日排程最多 20 個候選景點。')
  const ids = [...base.items, ...candidates.map(({ item }) => item)].map(({ id }) => id)
  if (
    new Set(ids).size !== ids.length ||
    ids.some((id) => id === originId || id === destinationId)
  ) {
    throw new Error('排程輸入含重複或保留的項目識別。')
  }
  if (candidates.some(({ votes }) => !Number.isSafeInteger(votes) || votes < 0)) {
    throw new Error('排程輸入含無效票數。')
  }

  const travel = orderedTravel(base, candidates)
  const fitsCalendar = date ? createItineraryTimeZoneCheck(date.day, date.timeZone) : undefined
  return (items: DayItem[]): DayEvaluation => {
    const draft = { ...base, items }
    const result = evaluateDay(draft, travel)
    if (result.canSave && fitsCalendar && !fitsCalendar(draft, result)) {
      return {
        ...result,
        canSave: false,
        issues: [...result.issues, { code: 'time-zone', hard: true }],
      }
    }
    return result
  }
}

export function greedySchedule(
  base: DayDraft,
  candidates: readonly ScheduleCandidate[],
  date?: ScheduleDate,
) {
  const evaluate = createScheduleEvaluator(base, candidates, date)

  let items = [...base.items]
  let evaluation = evaluate(items)
  const remaining = [...candidates].sort((a, b) => compareId(a.item.id, b.item.id))
  const insertions = []
  while (remaining.length > 0) {
    let bestRequired: ScheduleInsertion | undefined
    let bestOptional: ScheduleInsertion | undefined
    for (const candidate of remaining) {
      const { winner } = findBestScheduleInsertion(candidate, { items, evaluation }, evaluate)
      if (!winner) continue
      if (candidate.required) {
        if (!bestRequired || compareScheduleInsertions(winner, bestRequired) < 0)
          bestRequired = winner
      } else if (
        winner.score > 0 &&
        (!bestOptional || compareScheduleInsertions(winner, bestOptional) < 0)
      ) {
        bestOptional = winner
      }
    }
    const selected = bestRequired ?? bestOptional
    if (!selected) break
    items = selected.items
    evaluation = selected.evaluation
    remaining.splice(remaining.indexOf(selected.candidate), 1)
    insertions.push({
      id: selected.candidate.item.id,
      votes: selected.candidate.votes,
      score: selected.score,
      travelChange: selected.travelChange,
      waitChange: selected.waitChange,
    })
  }

  const unplaced = remaining.map((candidate) => {
    const { winner, failures } = findBestScheduleInsertion(
      candidate,
      { items, evaluation },
      evaluate,
    )
    const reasons: (ScheduleIssue['code'] | 'low-score')[] = winner
      ? ['low-score']
      : [...failures.keys()]
    return {
      id: candidate.item.id,
      name: candidate.item.name,
      required: candidate.required,
      reasons,
      details: winner ? [] : [...failures.values()],
    }
  })
  return {
    draft: { ...base, items },
    evaluation,
    insertions,
    unplaced,
    canApply: evaluation.canSave && !unplaced.some(({ required }) => required),
  }
}
