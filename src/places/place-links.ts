import type { PlaceValues } from './place'

const googleHosts = new Set([
  'google.com', 'www.google.com', 'maps.google.com',
  'google.com.tw', 'www.google.com.tw', 'maps.google.com.tw',
])
const coordinateQuery = /^\s*[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?\s*,\s*[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?\s*$/iu

export function placeSourceLink(value?: string) {
  if (!value || value.length > 1024 || !URL.canParse(value)) return ''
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
  if (googleHosts.has(url.hostname) && path === '/' && /^\d+$/u.test(url.searchParams.get('cid') ?? '')) {
    url.pathname = '/maps'
    return url.href.length <= 1024 ? url.href : ''
  }
  if (googleHosts.has(url.hostname) && /^\/maps(?:\/|$)/u.test(path)) return checked
  if (url.hostname === 'maps.app.goo.gl' && /^\/[a-z0-9]+\/?$/iu.test(path)) return checked
  if (url.hostname === 'goo.gl' && /^\/maps\/[a-z0-9]+\/?$/iu.test(path)) return checked
  return ''
}

type MapPlace = Pick<PlaceValues, 'name' | 'location' | 'mapsUrl' | 'sourceUrl' | 'address'>

function searchUrl(query: string, placeId?: string) {
  const url = new URL('https://www.google.com/maps/search/')
  url.searchParams.set('api', '1')
  url.searchParams.set('query', query)
  if (placeId) url.searchParams.set('query_place_id', placeId)
  return url.href
}

function classifyMapsLink(value?: string) {
  const link = googleMapsLink(value)
  if (!link) return null
  const url = new URL(link)
  const route = url.pathname.split('/')
  const placeName = decodePathPart(route[3] ?? '')
  const coords = [url.searchParams.get('query'), url.searchParams.get('q'), placeName]
    .find((value) => value && coordinateQuery.test(value))
  const [placeId, duplicateId] = url.searchParams.getAll('query_place_id')
  if (route[2] === 'search' && url.searchParams.get('api') === '1' &&
    placeId && duplicateId === undefined && /^[A-Za-z0-9_-]+$/u.test(placeId)) {
    return { kind: 'id', placeId, link } as const
  }
  if (url.hostname === 'maps.app.goo.gl' || url.hostname === 'goo.gl' ||
    /^\d+$/u.test(url.searchParams.get('cid') ?? '') ||
    (route[2] === 'place' && placeName && !placeName.startsWith('@') && !coordinateQuery.test(placeName))) {
    return { kind: 'provided', link } as const
  }
  if (coords) return { kind: 'coordinates', link } as const
  return null
}

function decodePathPart(value: string) {
  try {
    return decodeURIComponent(value)
  } catch {
    return ''
  }
}

export function placeMapSearch(place: MapPlace, destination: string) {
  const provided = [classifyMapsLink(place.mapsUrl), classifyMapsLink(place.sourceUrl)]
  const details = provided.find((item) => item?.kind === 'provided')
  const identified = provided.find((item) => item?.kind === 'id')
  const point = place.location
  const coordinates = point ? searchUrl([point.lat, point.lng].join(',')) :
    provided.find((item) => item?.kind === 'coordinates')?.link
  const name = place.name.trim()
  if (details) return { kind: 'details', url: details.link, coordinates } as const
  if (identified) {
    return {
      kind: 'details', url: name && !coordinateQuery.test(name)
        ? searchUrl(name, identified.placeId)
        : identified.link,
      coordinates,
    } as const
  }
  if (!name || coordinateQuery.test(name)) return { kind: 'unconfirmed', coordinates } as const
  const address = place.address?.trim()
  const precise = address && searchUrl([name, address].join(','))
  if (precise && precise.length <= 2048) return { kind: 'address', url: precise, coordinates } as const
  const local = searchUrl([name, destination.trim()].filter(Boolean).join(','))
  return { kind: 'search', url: local.length <= 2048 ? local : searchUrl(name), coordinates } as const
}
