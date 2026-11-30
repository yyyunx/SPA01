import type { OpeningDay } from '../places/place'
import { itineraryFitsTimeZone } from './itinerary-timezone'
import { evaluateDay } from './manual-day'
import type { DayDraft } from './manual-day'
import { rescuePrefixIds } from './rescue-anchors'

export function planCrossDayMove(
  source: DayDraft,
  destination: DayDraft,
  itemId: string,
  opening?: OpeningDay,
  destinationDate?: { day: number; timeZone: string },
) {
  const item = source.items.find((current) => current.id === itemId)
  if (
    !item ||
    item.completed ||
    rescuePrefixIds(source).has(itemId) ||
    destination.items.some((current) => current.id === itemId)
  )
    return null

  const moving = {
    ...item,
    routeRevision: (item.routeRevision ?? 0) + 1,
    opening: item.kind === 'visit' && opening !== undefined ? opening : item.opening,
  }
  const sourceDraft = {
    ...source,
    items: source.items.filter((current) => current.id !== itemId),
  }
  const sourceEvaluation = evaluateDay(sourceDraft)
  let destinationDraft = { ...destination, items: [...destination.items, moving] }
  let destinationEvaluation = evaluateDay(destinationDraft)
  const canPlace = (draft: DayDraft, evaluation: typeof destinationEvaluation) =>
    evaluation.canSave &&
    (!destinationDate ||
      itineraryFitsTimeZone(destinationDate.day, draft, destinationDate.timeZone))
  const hardIssues = (value: typeof destinationEvaluation) =>
    value.issues.filter((issue) => issue.hard).length
  for (
    let position = destination.items.length - 1;
    position >= rescuePrefixIds(destination).size &&
    !canPlace(destinationDraft, destinationEvaluation);
    position--
  ) {
    const items = [...destination.items]
    items.splice(position, 0, moving)
    const candidate = { ...destination, items }
    const estimate = evaluateDay(candidate)
    if (
      canPlace(candidate, estimate) ||
      hardIssues(estimate) < hardIssues(destinationEvaluation)
    ) {
      destinationDraft = candidate
      destinationEvaluation = estimate
    }
  }
  return {
    source: sourceDraft,
    destination: destinationDraft,
    sourceEvaluation,
    destinationEvaluation,
    moving,
    canApply: sourceEvaluation.canSave && destinationEvaluation.canSave,
  }
}
