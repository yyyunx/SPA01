import {
  displayOpeningDay,
  distanceMeters,
  normalizePlaceName,
  parseOpeningIntervals,
  parsePlaceCoordinates,
  weekdayKeys,
  weekdays,
} from './place'
import type { PlaceCategory, PlaceLocation, PlaceValues, Weekday } from './place'
import {
  classifyMapsLink,
  coordinatesFromMapsLink,
  googleMapsLink,
  placeSourceLink,
} from './place-links'
import type { PlaceCandidate } from './place-catalog'

type LocationReview = { address: string; mapsUrl: string; sourceUrl: string }

export type PlaceDraft = {
  name: string
  category: PlaceCategory
  latitude: string
  longitude: string
  sourceUrl: string
  address: string
  mapsUrl: string
  notes: string
  stayMinutes: string
  hours: Record<Weekday, string>
  locationReview?: LocationReview
}

export function draftPlace(value?: Partial<PlaceValues>): PlaceDraft {
  return {
    name: value?.name ?? '',
    category: value?.category ?? 'other',
    latitude: value?.location?.lat.toString() ?? '',
    longitude: value?.location?.lng.toString() ?? '',
    sourceUrl: value?.sourceUrl ?? '',
    address: value?.address ?? '',
    mapsUrl: value?.mapsUrl ?? '',
    notes: value?.notes ?? '',
    stayMinutes: String(value?.stayMinutes ?? 45),
    hours: Object.fromEntries(
      weekdayKeys.map((day) => [day, displayOpeningDay(value?.hours?.[day] ?? null)]),
    ) as PlaceDraft['hours'],
  }
}

export function draftLocation(draft: PlaceDraft) {
  return parsePlaceCoordinates(draft.latitude, draft.longitude)
}

export function placeValues(draft: PlaceDraft): PlaceValues {
  const name = draft.name.trim()
  if (name.length === 0 || name.length > 100 || /\p{Cc}/u.test(name))
    throw new Error('景點名稱需為 1 至 100 個字元。')
  const notes = draft.notes.trim()
  if (notes.length > 600) throw new Error('景點備註最多 600 個字元。')
  const sourceUrl = placeSourceLink(draft.sourceUrl.trim())
  if (draft.sourceUrl.trim() && !sourceUrl)
    throw new Error('請輸入有效的 HTTP 或 HTTPS 來源連結。')
  const address = draft.address.trim()
  if (address.length > 240) throw new Error('地址最多 240 個字元。')
  const mapsUrl = googleMapsLink(draft.mapsUrl.trim())
  if (draft.mapsUrl.trim() && !mapsUrl) throw new Error('請輸入有效的 HTTPS Google Maps 連結。')
  const stayMinutes = Number(draft.stayMinutes)
  if (!Number.isInteger(stayMinutes) || stayMinutes < 1 || stayMinutes > 1440)
    throw new Error('停留時間須為 1 至 1440 分鐘的整數。')
  const location = draftLocation(draft)
  const hours = Object.fromEntries(
    weekdayKeys.map((day) => {
      try {
        return [day, parseOpeningIntervals(draft.hours[day])]
      } catch (error) {
        throw new Error(
          weekdays[day] + '的' + (error instanceof Error ? error.message : '營業時間格式有誤。'),
          { cause: error },
        )
      }
    }),
  ) as PlaceValues['hours']
  return {
    name,
    category: draft.category,
    location,
    sourceUrl,
    notes,
    stayMinutes,
    hours,
    ...(address ? { address } : {}),
    ...(mapsUrl ? { mapsUrl } : {}),
  }
}

const positionTolerance = 75

export function applyUnlocatedAddress(draft: PlaceDraft, address: string): PlaceDraft {
  const location = draftLocation(draft)
  if (normalizePlaceName(address) === normalizePlaceName(draft.address) || (!location && !draft.address))
    return { ...draft, address: address.trim() }
  return {
    ...movePlaceDraft(draft, null), address: address.trim(), locationReview: undefined,
    mapsUrl: '', sourceUrl: classifyMapsLink(draft.sourceUrl) ? '' : draft.sourceUrl,
  }
}

export function movePlaceDraft(draft: PlaceDraft, point: PlaceLocation | null): PlaceDraft {
  const previous = draftLocation(draft)
  const moved = point && (!previous || distanceMeters(previous, point) > positionTolerance)
  const next = {
    ...draft,
    latitude: point ? String(point.lat) : '',
    longitude: point ? String(point.lng) : '',
  }
  if (!moved) return next

  const prior = draft.locationReview
  const review: LocationReview = {
    address: draft.address || prior?.address || '',
    mapsUrl: '',
    sourceUrl: '',
  }
  for (const field of ['mapsUrl', 'sourceUrl'] as const) {
    const reference = classifyMapsLink(draft[field] || prior?.[field])
    if (!reference) continue
    const pinned = coordinatesFromMapsLink(reference.link)
    if (pinned && distanceMeters(pinned, point) <= positionTolerance) next[field] = reference.link
    else {
      next[field] = ''
      if (!pinned && (reference.kind === 'provided' || reference.kind === 'id'))
        review[field] = reference.link
    }
  }
  next.address = ''
  next.locationReview = Object.values(review).some(Boolean) ? review : undefined
  return next
}

export function applyPlaceCandidate(
  draft: PlaceDraft,
  candidate: PlaceCandidate,
  intent: 'replace' | 'locate',
  mapsUrl = '',
) {
  if (intent === 'locate') {
    const located = movePlaceDraft(draft, candidate.location)
    return {
      ...located,
      address: candidate.address,
      sourceUrl: located.sourceUrl || candidate.sourceUrl,
      ...(located.locationReview && {
        locationReview: { ...located.locationReview, address: '' },
      }),
    }
  }
  const previous = draftLocation(draft)
  const same =
    normalizePlaceName(draft.name) === normalizePlaceName(candidate.name) &&
    previous !== null &&
    distanceMeters(previous, candidate.location) <= positionTolerance
  const priorLink = classifyMapsLink(draft.mapsUrl)
  const existingDetails =
    priorLink?.kind === 'provided' || priorLink?.kind === 'id' ? draft.mapsUrl : ''
  const candidateLink = classifyMapsLink(mapsUrl)
  const location = coordinatesFromMapsLink(mapsUrl) ?? candidate.location
  return {
    ...draft,
    name: candidate.name,
    category: same ? draft.category : candidate.category,
    address: candidate.address,
    sourceUrl: candidate.sourceUrl,
    latitude: String(location.lat),
    longitude: String(location.lng),
    mapsUrl:
      candidateLink?.kind === 'provided' || candidateLink?.kind === 'id'
        ? mapsUrl
        : same
          ? existingDetails
          : '',
    hours: same ? draft.hours : draftPlace().hours,
    locationReview: undefined,
  }
}

export function applyMapsReference(
  draft: PlaceDraft,
  value: string,
  linkName?: string,
): PlaceDraft {
  const reference = classifyMapsLink(value)
  if (!reference) return draft
  const location = coordinatesFromMapsLink(value)
  const identityChanged = Boolean(linkName && draft.name &&
    normalizePlaceName(linkName) !== normalizePlaceName(draft.name))
  const baseline = identityChanged
    ? { ...draftPlace(), name: draft.name, notes: draft.notes, stayMinutes: draft.stayMinutes }
    : draft
  const next = location ? movePlaceDraft(baseline, location) : baseline
  const previous = classifyMapsLink(baseline.mapsUrl)
  const keepDetail =
    (previous?.kind === 'id' || previous?.kind === 'provided') &&
    (reference.kind === 'coordinates' || reference.kind === 'search')
  const review = next.locationReview
  return {
    ...next,
    name: (linkName || draft.name).slice(0, 100),
    mapsUrl: keepDetail ? next.mapsUrl : reference.link,
    locationReview:
      review && (reference.kind === 'id' || reference.kind === 'provided')
        ? { ...review, mapsUrl: '' }
        : review,
  }
}
