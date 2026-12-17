import { placeSourceLink } from './place-links'
import { isPlaceLocation, normalizePlaceName, placeCategories } from './place'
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
    return (data.rows as unknown[]).filter((row): row is CatalogRow =>
      Array.isArray(row) && row.length === 8 &&
      [0, 1, 2, 3, 6, 7].every((index) => typeof row[index] === 'string') &&
      isPlaceLocation({ lat: row[4], lng: row[5] }),
    )
  }).catch((error: unknown) => {
    catalog = undefined
    throw error
  })
  return catalog
}

const normalize = (text: string) => normalizePlaceName(text).replaceAll('台', '臺')

export async function findPlaceCandidates(input: string, destination: string, addressOnly = false): Promise<PlaceCandidate[]> {
  if (input.length > 1024) return []
  const query = normalize(input)
  if (!query) return []
  const area = normalize(destination)
  const rows = await catalogRows()
  const compact = (value: string) => normalize(value).replace(/[\s,，]/gu, '')
  const addressQuery = compact(query)
  const matches = rows.flatMap((row) => {
    const [, title, city, address] = row
    const name = normalize(title)
    const placeAddress = compact(address)
    const local = Boolean(area && ((city && area.includes(normalize(city).replace(/[縣市]$/u, ''))) ||
      normalize(address).includes(area)))
    const rank = !addressOnly && name === query ? 4 : placeAddress === addressQuery ? 3 :
      !addressOnly && name.includes(query) ? 2 : placeAddress.includes(addressQuery) ? 1 : 0
    return rank ? [{ row, rank, local }] : []
  })
  const seen = new Set<string>()
  return matches
    .sort((a, b) => b.rank - a.rank || Number(b.local) - Number(a.local) ||
      a.row[1].length - b.row[1].length || a.row[3].localeCompare(b.row[3], 'zh-TW'))
    .flatMap(({ row: [id, title, city, address, lat, lng, category, sourceUrl] }) => {
      const key = JSON.stringify([title, address, lat, lng])
      if (seen.has(key)) return []
      seen.add(key)
      return [{
        id, name: title, city, address, location: { lat, lng },
        category: Object.hasOwn(placeCategories, category) ? category : 'other', sourceUrl: placeSourceLink(sourceUrl),
      }]
    })
    .slice(0, 12)
}

export function externalOsmSearch(name: string, destination: string) {
  const url = new URL('https://www.openstreetmap.org/search')
  url.searchParams.set('query', [name.trim(), destination.trim()].filter(Boolean).join(' '))
  return url.href
}
