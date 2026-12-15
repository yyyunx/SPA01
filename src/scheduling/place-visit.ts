import { scheduledWeekday } from '../places/place'
import type { PlaceValues } from '../places/place'
import type { DayDraft, DayItem } from './manual-day'
import { sameScheduleValue } from './rebase-day'
import { rescuePrefixIds } from './rescue-anchors'

type CollectionPlace = Pick<PlaceValues, 'name' | 'location' | 'hours' | 'stayMinutes'>

export function visitPlaceDetails(place: CollectionPlace, day: number) {
  return {
    name: place.name,
    location: place.location,
    opening: place.hours[scheduledWeekday(day)],
  }
}

export function projectDayPlaces(
  draft: DayDraft,
  day: number,
  find: (id: string) => CollectionPlace | null | undefined,
) {
  const protectedIds = rescuePrefixIds(draft)
  const missing: DayItem[] = []
  const changed: DayItem[] = []
  const relocated = new Set<string>()
  const items = draft.items.map((item) => {
    if (!item.placeId || item.kind !== 'visit' || item.completed || protectedIds.has(item.id))
      return item
    const place = find(item.placeId)
    if (!place) {
      missing.push(item)
      return item
    }
    const updated = { ...item, ...visitPlaceDetails(place, day) }
    if (sameScheduleValue(updated, item)) return item
    changed.push(item)
    if (!sameScheduleValue(item.location, updated.location)) relocated.add(item.id)
    return updated
  })
  return {
    missing,
    changed,
    draft: changed.length
      ? {
          ...draft,
          items,
          overrides: draft.overrides.filter(
            ({ from, to }) => !relocated.has(from) && !relocated.has(to),
          ),
        }
      : draft,
  }
}
