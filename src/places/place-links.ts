import type { PlaceValues } from './place'

const googleHosts = new Set([
  'google.com', 'www.google.com', 'maps.google.com',
  'google.com.tw', 'www.google.com.tw', 'maps.google.com.tw',
])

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
  if (googleHosts.has(url.hostname) && /^\/maps(?:\/|$)/u.test(path)) return checked
  if (url.hostname === 'maps.app.goo.gl' && /^\/[a-z0-9]+\/?$/iu.test(path)) return checked
  if (url.hostname === 'goo.gl' && /^\/maps\/[a-z0-9]+\/?$/iu.test(path)) return checked
  return ''
}

type MapPlace = Pick<PlaceValues, 'name' | 'location' | 'mapsUrl' | 'sourceUrl' | 'address'>

export function placeMapSearch(place: MapPlace) {
  const provided = googleMapsLink(place.mapsUrl) || googleMapsLink(place.sourceUrl)
  if (provided) return { url: provided, kind: 'provided' } as const
  const point = place.location
  const query = point ? [point.lat, point.lng].join(',') : [place.name, place.address].filter(Boolean).join(' ')
  const url = new URL('https://www.google.com/maps/search/')
  url.searchParams.set('api', '1')
  url.searchParams.set('query', query)
  return { url: url.href, kind: point ? 'coordinates' : 'search' } as const
}
