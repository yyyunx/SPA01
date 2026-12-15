import type { OpeningDay, OpeningInterval } from './place'

type OpeningPoint = { day: number; hour: number; minute: number }
type OpeningPeriod = { open: OpeningPoint; close?: OpeningPoint | null }
type GoogleHours = { periods?: OpeningPeriod[]; weekdayDescriptions?: string[] }
type Attribution = { provider?: string; providerURI?: string }
type GooglePlace = {
  id: string
  displayName?: string | null
  formattedAddress?: string | null
  location?: { lat(): number; lng(): number } | null
  attributions?: Attribution[] | null
  regularOpeningHours?: GoogleHours | null
  currentOpeningHours?: GoogleHours | null
  utcOffsetMinutes?: number | null
  businessStatus?: string | null
  fetchFields(options: { fields: string[] }): Promise<{ place: GooglePlace }>
}
type PlacesLibrary = {
  Place: {
    new (options: { id: string }): GooglePlace
    searchByText(options: { textQuery: string; fields: string[]; maxResultCount: number }):
      Promise<{ places: GooglePlace[] }>
  }
}
type MapsWindow = Window & {
  google?: { maps?: { importLibrary(name: 'places'): Promise<PlacesLibrary> } }
  tripSyncGoogleMapsReady?: () => void
}

const browserKey = import.meta.env.DEV ? import.meta.env.VITE_GOOGLE_MAPS_DEMO_KEY?.trim() : undefined
export const googleHoursEnabled = Boolean(browserKey)

let placesLibrary: Promise<PlacesLibrary> | undefined

function loadPlacesLibrary() {
  placesLibrary ??= new Promise<PlacesLibrary>((resolve, reject) => {
    const mapsWindow = window as MapsWindow
    const existing = mapsWindow.google?.maps
    if (existing?.importLibrary) {
      resolve(existing.importLibrary('places'))
      return
    }
    if (!browserKey) {
      reject(new Error('尚未設定 Google Maps 查詢。'))
      return
    }
    const script = document.createElement('script')
    const url = new URL('https://maps.googleapis.com/maps/api/js')
    url.search = new URLSearchParams({
      key: browserKey, loading: 'async', language: 'zh-TW', callback: 'tripSyncGoogleMapsReady',
    }).toString()
    script.async = true
    script.src = url.href
    const fail = () => {
      window.clearTimeout(timeout)
      delete mapsWindow.tripSyncGoogleMapsReady
      script.remove()
      reject(new Error('Google Maps 暫時無法使用。'))
    }
    const timeout = window.setTimeout(fail, 10000)
    script.onerror = fail
    mapsWindow.tripSyncGoogleMapsReady = () => {
      const maps = mapsWindow.google?.maps
      if (!maps?.importLibrary) {
        fail()
        return
      }
      window.clearTimeout(timeout)
      delete mapsWindow.tripSyncGoogleMapsReady
      resolve(maps.importLibrary('places'))
    }
    document.head.append(script)
  }).catch((error: unknown) => {
    placesLibrary = undefined
    throw error
  })
  return placesLibrary
}

export async function searchGooglePlaces(query: string) {
  const { Place } = await loadPlacesLibrary()
  const { places } = await Place.searchByText({
    textQuery: query,
    fields: ['id', 'displayName', 'formattedAddress', 'attributions'],
    maxResultCount: 5,
  })
  return places
}

export async function fetchGooglePlaceHours(id: string, appointment = false) {
  const { Place } = await loadPlacesLibrary()
  const fields = ['regularOpeningHours', 'businessStatus', 'attributions']
  if (appointment) fields.push('currentOpeningHours', 'utcOffsetMinutes')
  const { place } = await new Place({ id }).fetchFields({ fields })
  return place
}

export async function fetchGooglePlaceLocation(id: string) {
  const { Place } = await loadPlacesLibrary()
  const { place } = await new Place({ id }).fetchFields({ fields: ['location'] })
  return place.location ? { lat: place.location.lat(), lng: place.location.lng() } : null
}

const dayMinutes = 1440
const weekMinutes = 7 * dayMinutes
const dayMilliseconds = 86400000

export function isGooglePlaceClosed(place: Pick<GooglePlace, 'businessStatus'>) {
  return place.businessStatus === 'CLOSED_TEMPORARILY' || place.businessStatus === 'CLOSED_PERMANENTLY'
}

function hoursForDay(periods: OpeningPeriod[] | undefined, weekday: number): OpeningDay {
  if (!periods) return null
  const toMinute = ({ day, hour, minute }: OpeningPoint) => day * dayMinutes + hour * 60 + minute
  const dayStart = weekday * dayMinutes
  const ranges: OpeningInterval[] = []
  for (const { open, close } of periods) {
    const starts = toMinute(open)
    if (!close) return starts === 0 && periods.length === 1 ? [[0, dayMinutes]] : null
    const closing = toMinute(close)
    if (closing === starts) continue
    const ends = closing < starts ? closing + weekMinutes : closing
    for (const shift of [0, -weekMinutes]) {
      const start = Math.max(0, starts + shift - dayStart)
      const end = Math.min(dayMinutes, ends + shift - dayStart)
      if (start < end) ranges.push([start, end])
    }
  }
  const merged: OpeningInterval[] = []
  for (const range of ranges.sort(([a], [b]) => a - b)) {
    const previous = merged.at(-1)
    if (previous && previous[1] >= range[0]) previous[1] = Math.max(previous[1], range[1])
    else merged.push(range)
  }
  return merged
}

export function googleOpeningForVisit(
  place: Pick<GooglePlace, 'businessStatus' | 'regularOpeningHours' | 'currentOpeningHours' | 'utcOffsetMinutes'>,
  day: number,
  now = Date.now(),
): OpeningDay {
  if (isGooglePlaceClosed(place)) return []
  const weekday = new Date(day * dayMilliseconds).getUTCDay()
  if (typeof place.utcOffsetMinutes === 'number') {
    const today = Math.floor((now + place.utcOffsetMinutes * 60000) / dayMilliseconds)
    if (day >= today && day < today + 7) {
      const current = hoursForDay(place.currentOpeningHours?.periods, weekday)
      if (current !== null) return current
    }
  }
  return hoursForDay(place.regularOpeningHours?.periods, weekday)
}
