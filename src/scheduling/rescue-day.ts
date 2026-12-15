import type { DayDraft } from './manual-day'
import type { rescuePlan } from './rescue-plan'
import { retainedResumePoints } from './rescue-anchors'

/** 將剩餘草稿接回原日程，保留已過活動與歷次重排錨點。 */
export function composeRescueDay(
  original: DayDraft,
  result: ReturnType<typeof rescuePlan>,
): DayDraft {
  if (!result.canApply) throw new Error(result.message)
  const rows = new Map(result.plan.evaluation.rows.map((row) => [row.id, row]))
  const prefixIds = new Set(result.prefix.map(({ id }) => id))
  const prefixOverrides = original.overrides.filter(
    ({ from, to }) => prefixIds.has(to) && (from === 'origin' || prefixIds.has(from)),
  )
  return {
    ...result.plan.draft,
    ...(result.prefix.length
      ? {
          start: original.start,
          origin: original.origin,
          overrides: [
            ...new Map(
              [...result.plan.draft.overrides, ...prefixOverrides].map((leg) => [
                JSON.stringify([leg.from, leg.to]),
                leg,
              ]),
            ).values(),
          ],
          resume: {
            afterId: result.prefix.at(-1)!.id,
            at: result.anchor,
            point: result.plan.draft.origin!,
            previous: retainedResumePoints(original, prefixIds),
          },
        }
      : {}),
    items: [
      ...result.prefix,
      ...result.plan.draft.items.map((item) => {
        const scheduled = { ...item, start: rows.get(item.id)!.starts }
        delete scheduled.notBefore
        return scheduled
      }),
    ],
  }
}
