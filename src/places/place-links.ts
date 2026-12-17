import { parsePlaceCoordinates } from './place'
import type { PlaceValues } from './place'

const googleHosts = new Set([
  'google.com', 'www.google.com', 'maps.google.com',
  'google.com.tw', 'www.google.com.tw', 'maps.google.com.tw',
])
const decimal = '[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:e[+-]?\\d+)?'
const coordinateQuery = new RegExp(`^\\s*(${decimal})\\s*,\\s*(${decimal})\\s*$`, 'iu')
const placePin = new RegExp(`!3d(${decimal})!4d(${decimal})(?=!|$)`, 'iu')

export function placeSourceLink(value?: string) {
  if (typeof value !== 'string' || /\p{Cc}/u.test(value) || value.length > 1024 || !URL.canParse(value)) return ''
  const url = new URL(value)
  return /^https?:$/u.test(url.protocol) && !url.username && !url.password &&
    url.href.length <= 1024 ? url.href : ''
}

export function googleMapsLink(value?: string) {
  const checked = placeSourceLink(value)
  if (!checked) return ''
  const url = new URL(checked)
  if (url.protocol !== 'https:' || url.port) return ''
  const path = url.pathname
  if (googleHosts.has(url.hostname) && path === '/' && (/^\d+$/u.test(url.searchParams.get('cid') ?? '') ||
      (url.hostname.startsWith('maps.') && url.searchParams.get('q')?.trim()))) {
    url.pathname = '/maps'
    return url.href.length <= 1024 ? url.href : ''
  }
  if (googleHosts.has(url.hostname) && /^\/maps(?:\/|$)/u.test(path)) return checked
  if (url.hostname === 'maps.app.goo.gl' && /^\/[a-z0-9]+\/?$/iu.test(path)) return checked
  if (url.hostname === 'goo.gl' && /^\/maps\/[a-z0-9]+\/?$/iu.test(path)) return checked
  return ''
}

type MapPlace = Pick<PlaceValues, 'name' | 'location' | 'mapsUrl' | 'sourceUrl' | 'address'>
type MapReferences = Pick<MapPlace, 'mapsUrl' | 'sourceUrl'>

export function googleMapsSearchUrl(query: string, placeId?: string) {
  const url = new URL('https://www.google.com/maps/search/')
  url.searchParams.set('api', '1')
  url.searchParams.set('query', query)
  if (placeId) url.searchParams.set('query_place_id', placeId)
  return url.href
}

function placeDetails({ mapsUrl, sourceUrl }: MapReferences) {
  return [mapsUrl, sourceUrl].map(classifyMapsLink)
    .find((link) => link?.kind === 'provided' || link?.kind === 'id')
}

export function googleMapsPlaceIdFor(place: MapReferences) {
  const link = placeDetails(place)
  return link?.kind === 'id' ? link.placeId : undefined
}

export function classifyMapsLink(value?: string) {
  const link = googleMapsLink(value)
  if (!link) return null
  const url = new URL(link)
  const route = url.pathname.split('/')
  const placeName = route[2] === 'place' ? decodePathPart((route[3] ?? '').replaceAll('+', ' ')).trim() : ''
  const query = url.searchParams.get('query')?.trim() || url.searchParams.get('q')?.trim() || ''
  const coords = coordinateQuery.exec(query) ?? coordinateQuery.exec(placeName)
  const detailedPin = placeName && !coords ? placePin.exec(decodePathPart(url.pathname)) : null
  const [placeId, duplicateId] = url.searchParams.getAll('query_place_id')
  if (route[2] === 'search' && url.searchParams.get('api') === '1' &&
    placeId && duplicateId === undefined && /^[A-Za-z0-9_-]+$/u.test(placeId)) {
    return { kind: 'id', placeId, link, query, coordinates: coords?.slice(1, 3) } as const
  }
  if (url.hostname === 'maps.app.goo.gl' || url.hostname === 'goo.gl' ||
    /^\d+$/u.test(url.searchParams.get('cid') ?? '') ||
    (route[2] === 'place' && placeName && !placeName.startsWith('@') && !coordinateQuery.test(placeName))) {
    return { kind: 'provided', link, query: placeName, coordinates: detailedPin?.slice(1, 3) } as const
  }
  if (coords) return { kind: 'coordinates', link, query: '', coordinates: coords.slice(1, 3) } as const
  return { kind: 'search', link, query, coordinates: undefined } as const
}

export function coordinatesFromMapsLink(value?: string) {
  const point = classifyMapsLink(value)?.coordinates
  if (!point) return null
  try {
    return parsePlaceCoordinates(point[0], point[1])
  } catch {
    return null
  }
}

function decodePathPart(value: string) {
  try {
    return decodeURIComponent(value)
  } catch {
    return ''
  }
}

export function placeMapSearch(place: MapPlace, destination: string) {
  const details = placeDetails(place)
  const point = place.location
  const coordinates = point ? googleMapsSearchUrl([point.lat, point.lng].join(',')) :
    [place.mapsUrl, place.sourceUrl].flatMap((value) => {
      const position = coordinatesFromMapsLink(value)
      return position ? [googleMapsSearchUrl([position.lat, position.lng].join(','))] : []
    })[0]
  const name = place.name.trim()
  if (details?.kind === 'provided') return { kind: 'details', url: details.link, coordinates } as const
  if (details?.kind === 'id') {
    return {
      kind: 'details', url: name && !coordinateQuery.test(name)
        ? googleMapsSearchUrl(name, details.placeId)
        : details.link,
      coordinates,
    } as const
  }
  const address = place.address?.trim()
  const searchableName = coordinateQuery.test(name) ? '' : name
  const precise = address && googleMapsSearchUrl([searchableName, address].filter(Boolean).join(','))
  if (precise && precise.length <= 2048) return { kind: 'address', url: precise, coordinates } as const
  if (!searchableName) return coordinates ? { kind: 'coordinates', url: coordinates, coordinates } as const
    : { kind: 'unconfirmed', coordinates } as const
  const local = googleMapsSearchUrl([name, destination.trim()].filter(Boolean).join(','))
  return { kind: 'search', url: local.length <= 2048 ? local : googleMapsSearchUrl(name), coordinates } as const
}
