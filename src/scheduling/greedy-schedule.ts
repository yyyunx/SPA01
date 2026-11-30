import { createItineraryTimeZoneCheck } from './itinerary-timezone'
import { preservesRescuePrefix } from './rescue-anchors'
import { createDayEvaluator, destinationId, originId, resolveTravel } from './manual-day'
import type {
  DayDraft,
  DayEvaluation,
  DayItem,
  DayTravel,
  ScheduleIssue,
  TravelOverride,
} from './manual-day'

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
  exactScore?: bigint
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

export type ScheduleEvaluator = (items: DayItem[]) => DayEvaluation
type DraftSchedule = Pick<ScheduleInsertion, 'items' | 'evaluation'>
type ScoreInsertion = (
  trial: Omit<ScheduleInsertion, 'score' | 'exactScore'>,
  current: DraftSchedule,
) => number | { score: number; exactScore: bigint }

export function hasPositiveInsertion(trial: ScheduleInsertion) {
  return trial.exactScore === undefined ? trial.score > 0 : trial.exactScore > 0n
}

export interface InsertionObjective {
  score: ScoreInsertion
  compare: (a: ScheduleInsertion, b: ScheduleInsertion) => number
  needsFirstStop?: (items: readonly DayItem[]) => boolean
}

export function baselineScoreUnits(visits: number, votes: number, travel: number, wait: number) {
  // 放大二十倍以整數表示基準公式。
  return 200 * visits + 100 * votes - 5 * travel - 2 * wait
}

const originalScore: ScoreInsertion = ({ candidate, travelChange, waitChange }) =>
  baselineScoreUnits(1, candidate.votes, travelChange, waitChange) / 20

export function findBestScheduleInsertion(
  candidate: ScheduleCandidate,
  current: DraftSchedule,
  evaluate: ScheduleEvaluator,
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
    const value = score(trial, current)
    const ranked = { ...trial, ...(typeof value === 'number' ? { score: value } : value) }
    if (!winner || compare(ranked, winner) < 0) winner = ranked
  }
  return { winner, failures }
}

function orderedTravel(day: DayDraft, candidates: readonly ScheduleCandidate[]): DayTravel {
  const overrides = new Map<string, TravelOverride[]>()
  const keyOf = (from: string, to: string) => JSON.stringify([from, to])
  for (const leg of day.overrides) {
    const key = keyOf(leg.from, leg.to)
    const existing = overrides.get(key)
    if (existing) existing.push(leg)
    else overrides.set(key, [leg])
  }
  const resolve: DayTravel = (point, other, from, to) =>
    resolveTravel(point, other, day.mode, overrides.get(keyOf(from, to)) ?? [], from, to)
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
      new Map(points.map((stop) => [stop.id, resolve(point, stop.point, id, stop.id)])),
    ]),
  )
  return (from, to, fromId, toId) =>
    day.resume && fromId === originId
      ? resolve(from, to, fromId, toId)
      : (matrix.get(fromId)?.get(toId) ?? resolve(from, to, fromId, toId))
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

  const evaluate = createDayEvaluator(base, orderedTravel(base, candidates))
  const fitsCalendar = date ? createItineraryTimeZoneCheck(date.day, date.timeZone) : undefined
  return (items: DayItem[]): DayEvaluation => {
    const draft = { ...base, items }
    const result = evaluate(items)
    if (!preservesRescuePrefix(base, items))
      return {
        ...result,
        canSave: false,
        issues: [...result.issues, { code: 'invalid-day', hard: true }],
      }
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
  return runGreedySchedule(base, candidates, createScheduleEvaluator(base, candidates, date))
}

export function runGreedySchedule(
  base: DayDraft,
  candidates: readonly ScheduleCandidate[],
  evaluate: ScheduleEvaluator,
  objective?: InsertionObjective,
  seed: DayItem[] = base.items,
) {
  let items = [...seed]
  let evaluation = evaluate(items)
  const existing = new Set(items.map(({ id }) => id))
  const remaining = candidates
    .filter(({ item }) => !existing.has(item.id))
    .sort((a, b) => compareId(a.item.id, b.item.id))
  const insertions = []
  const compare = objective?.compare ?? compareScheduleInsertions
  while (remaining.length > 0) {
    const needsFirstStop = objective?.needsFirstStop?.(items) ?? false
    let bestRequired: ScheduleInsertion | undefined
    let bestOptional: ScheduleInsertion | undefined
    for (const candidate of remaining) {
      const { winner } = findBestScheduleInsertion(
        candidate,
        { items, evaluation },
        evaluate,
        objective?.score,
        compare,
      )
      if (!winner) continue
      if (candidate.required) {
        if (!bestRequired || compare(winner, bestRequired) < 0) bestRequired = winner
      } else if (
        (hasPositiveInsertion(winner) || needsFirstStop) &&
        (!bestOptional || compare(winner, bestOptional) < 0)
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
      objective?.score,
      compare,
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
