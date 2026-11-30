import type { DayDraft, DayEvaluation, ResumeAnchor } from './manual-day'
import { sameScheduleValue } from './rebase-day'

export function resumePoints(draft: DayDraft): ResumeAnchor[] {
  if (!draft.resume) return []
  const { previous = [], ...current } = draft.resume
  return [...previous, current]
}

export function rescuePrefixIds(draft: DayDraft) {
  const last = Math.max(
    -1,
    ...resumePoints(draft).map(({ afterId }) =>
      draft.items.findIndex(({ id }) => id === afterId),
    ),
  )
  return new Set(draft.items.slice(0, last + 1).map(({ id }) => id))
}

export function preservesRescuePrefix(draft: DayDraft, items: DayDraft['items']) {
  const count = rescuePrefixIds(draft).size
  return draft.items.slice(0, count).every((item, index) => sameScheduleValue(item, items[index]))
}

export function currentActivity(draft: DayDraft, evaluation: DayEvaluation, now: number) {
  const anchors = resumePoints(draft).map((point) => ({
    ...point,
    index: draft.items.findIndex(({ id }) => id === point.afterId),
  }))
  return evaluation.rows.flatMap((row, index) => {
    const ends = Math.min(
      row.ends,
      ...anchors.filter((anchor) => anchor.index >= index).map(({ at }) => at),
    )
    return !row.completed && row.starts <= now && ends > now ? [{ ...row, ends }] : []
  })[0]
}

export function retainedResumePoints(draft: DayDraft, prefixIds: ReadonlySet<string>) {
  const grouped = new Map<string | null, ResumeAnchor[]>()
  for (const point of resumePoints(draft)) {
    if (point.afterId !== null && !prefixIds.has(point.afterId)) continue
    const group = grouped.get(point.afterId) ?? []
    group.push(point)
    grouped.set(point.afterId, group)
  }
  return [...grouped.values()].flatMap((points) => {
    const first = points.reduce((earliest, point) => (point.at < earliest.at ? point : earliest))
    const last = points.at(-1)!
    return first === last ? [last] : [first, last]
  })
}
