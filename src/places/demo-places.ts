import { normalizePlaceName } from './place'
import type { PlaceCategory, PlaceValues } from './place'

type DemoPlace = Pick<PlaceValues, 'name' | 'location' | 'category' | 'sourceUrl'> & {
  id: number
  district: string
}

// 名稱、行政區與座標取自臺南市政府觀光旅遊局「臺南景點」開放資料。
export const demoPlaceSource = 'https://data.gov.tw/dataset/6183'

const entries: Omit<DemoPlace, 'sourceUrl'>[] = [
  {
    id: 671,
    name: '安平古堡',
    district: '安平區',
    category: 'culture',
    location: { lat: 23.00092, lng: 120.16062 },
  },
  {
    id: 674,
    name: '赤崁樓',
    district: '中西區',
    category: 'culture',
    location: { lat: 22.99722, lng: 120.20242 },
  },
  {
    id: 806,
    name: '安平樹屋',
    district: '安平區',
    category: 'culture',
    location: { lat: 23.00331, lng: 120.15956 },
  },
  {
    id: 572,
    name: '奇美博物館',
    district: '仁德區',
    category: 'culture',
    location: { lat: 22.93482, lng: 120.22619 },
  },
  {
    id: 739,
    name: '原林百貨',
    district: '中西區',
    category: 'shopping',
    location: { lat: 22.99234, lng: 120.20239 },
  },
  {
    id: 1324,
    name: '四草綠色隧道',
    district: '安南區',
    category: 'nature',
    location: { lat: 23.0197790406519, lng: 120.13576945609 },
  },
]

const demoPlaces: DemoPlace[] = entries.map((place) => ({
  ...place,
  sourceUrl: `https://www.twtainan.net/zh-tw/attractions/detail/${place.id}/`,
}))

export function searchDemoPlaces(input: string, category: PlaceCategory | '') {
  const query = normalizePlaceName(input)
  if (!query) return []
  return demoPlaces.filter(
    (place) =>
      normalizePlaceName(place.name + ' ' + place.district).includes(query) &&
      (!category || place.category === category),
  )
}
