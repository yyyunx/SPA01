import { normalizePlaceName, placeCategories } from './place'
import type { PlaceCategory, PlaceLocation } from './place'

type CatalogRow = [string, string, string, string, number, number, PlaceCategory, string]
export interface PlaceCandidate {
  id: string
  name: string
  city: string
  address: string
  location: PlaceLocation
  category: PlaceCategory
  sourceUrl: string
}

let catalog: Promise<CatalogRow[]> | undefined

function catalogRows() {
  catalog ??= fetch(`${import.meta.env.BASE_URL}place-catalog-v1.json`, {
    signal: AbortSignal.timeout(8000),
  }).then(async (response) => {
    if (!response.ok) throw new Error('景點資料暫時無法載入。')
    const data = await response.json()
    if (!Array.isArray(data.rows)) throw new Error('景點資料格式有誤。')
    return data.rows as CatalogRow[]
  }).catch((error: unknown) => {
    catalog = undefined
    throw error
  })
  return catalog
}

const normalize = (text: string) => normalizePlaceName(text).replaceAll('台', '臺')

export async function findPlaceCandidates(name: string, destination: string): Promise<PlaceCandidate[]> {
  const query = normalize(name)
  if (!query) return []
  const area = normalize(destination)
  const rows = await catalogRows()
  const matches = rows.filter(([, title]) => normalize(title).includes(query))
  const local = matches.filter(([, , city, address]) =>
    area && (area.includes(normalize(city).replace(/[縣市]$/u, '')) || normalize(address).includes(area)),
  )
  const seen = new Set<string>()
  return (local.length ? local : matches)
    .sort((a, b) => Number(normalize(b[1]) === query) - Number(normalize(a[1]) === query) ||
      a[1].length - b[1].length || a[3].localeCompare(b[3], 'zh-TW'))
    .flatMap(([id, title, city, address, lat, lng, category, sourceUrl]) => {
      const key = JSON.stringify([title, address, lat, lng])
      if (seen.has(key)) return []
      seen.add(key)
      return [{
        id, name: title, city, address, location: { lat, lng },
        category: Object.hasOwn(placeCategories, category) ? category : 'other', sourceUrl,
      }]
    })
    .slice(0, 12)
}

export function externalOsmSearch(name: string, destination: string) {
  const url = new URL('https://www.openstreetmap.org/search')
  url.searchParams.set('query', [name.trim(), destination.trim()].filter(Boolean).join(' '))
  return url.href
}
