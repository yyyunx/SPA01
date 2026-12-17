export const placeCategories = {
  culture: '人文古蹟',
  nature: '自然戶外',
  food: '餐飲美食',
  shopping: '購物逛街',
  activity: '體驗活動',
  other: '其他',
} as const

export type PlaceCategory = keyof typeof placeCategories
export type PlaceLocation = { lat: number; lng: number }
export type OpeningInterval = [start: number, end: number]
export type OpeningDay = OpeningInterval[] | null
export const weekdays = {
  mon: '星期一',
  tue: '星期二',
  wed: '星期三',
  thu: '星期四',
  fri: '星期五',
  sat: '星期六',
  sun: '星期日',
} as const
export type Weekday = keyof typeof weekdays
export const weekdayKeys = Object.keys(weekdays) as Weekday[]

export function scheduledWeekday(day: number) {
  return weekdayKeys[(new Date(day * 86400000).getUTCDay() + 6) % 7]
}

export interface PlaceValues {
  name: string
  category: PlaceCategory
  location: PlaceLocation | null
  sourceUrl: string
  address?: string
  mapsUrl?: string
  notes: string
  stayMinutes: number
  hours: Record<Weekday, OpeningDay>
}

export function isPlaceLocation(value: unknown): value is PlaceLocation {
  return !!value && typeof value === 'object' &&
    'lat' in value && typeof value.lat === 'number' && Math.abs(value.lat) <= 90 &&
    'lng' in value && typeof value.lng === 'number' && Math.abs(value.lng) <= 180
}

const decimal = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/u

export function parsePlaceCoordinates(latText: string, lngText: string): PlaceLocation | null {
  const latitude = latText.trim()
  const longitude = lngText.trim()
  if (!latitude && !longitude) return null
  if (!decimal.test(latitude) || !decimal.test(longitude))
    throw new Error('請輸入有效的緯度及經度。')
  const lat = Number(latitude)
  const lng = Number(longitude)
  if (!isPlaceLocation({ lat, lng }))
    throw new Error('座標範圍須為緯度 −90 至 90、經度 −180 至 180。')
  return { lat, lng }
}

function readOpeningMinute(value: string) {
  if (value === '24:00') return 1440
  const parsed = /^([01]?\d|2[0-3]):([0-5]\d)$/u.exec(value)
  if (!parsed) throw new Error('營業時間請使用 HH:MM 格式。')
  return Number(parsed[1]) * 60 + Number(parsed[2])
}

export function parseOpeningIntervals(value: string): OpeningDay {
  const text = value.normalize('NFKC').trim()
  if (!text) return null
  if (text === '休息') return []

  const intervals = text
    .split(/[,、]/u)
    .map((part): OpeningInterval => {
      const [start, end, ...remaining] = part.trim().split(/\s*[-–—~至]\s*/u)
      if (remaining.length || !start || !end)
        throw new Error('請輸入起訖時間，例如 08:30–17:30。')
      const result: OpeningInterval = [readOpeningMinute(start), readOpeningMinute(end)]
      if (result[0] >= result[1])
        throw new Error('營業結束時間須晚於開始時間。跨午夜請分兩天填寫。')
      return result
    })
    .sort(([first], [second]) => first - second)

  if (intervals.length > 3) throw new Error('同一天最多可設定三段營業時間。')
  if (intervals.some(([start], index) => index > 0 && intervals[index - 1][1] > start)) {
    throw new Error('同一天的營業時間不可重疊。')
  }
  return intervals
}

export function displayOpeningDay(hours: OpeningDay): string {
  const clock = (minute: number) =>
    `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`
  if (!hours) return ''
  return hours.map(([start, end]) => clock(start) + '–' + clock(end)).join(', ') || '休息'
}

export function visitWindowConflict(hours: OpeningDay, start: number, end: number) {
  if (hours === null || hours.some(([from, to]) => start >= from && end <= to)) return null
  if (!hours.length) return '當天休息。'
  const active = hours.find(([from, to]) => start >= from && start < to)
  if (active) return '停留時間超過關門時間。'
  return hours.some(([from]) => start < from) ? '抵達時尚未營業。' : '抵達時已關門。'
}

export function normalizePlaceName(value: string) {
  return value.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLocaleLowerCase('zh-TW')
}

export function distanceMeters(left: PlaceLocation, right: PlaceLocation) {
  const radians = Math.PI / 180
  const sinLatitude = Math.sin(((right.lat - left.lat) * radians) / 2)
  const sinLongitude = Math.sin(((right.lng - left.lng) * radians) / 2)
  const fraction =
    sinLatitude ** 2 +
    Math.cos(left.lat * radians) * Math.cos(right.lat * radians) * sinLongitude ** 2
  return 2 * 6371008.8 * Math.asin(Math.sqrt(Math.min(1, fraction)))
}

export function duplicatePlaces<T extends Pick<PlaceValues, 'name' | 'location'>>(
  candidate: Pick<PlaceValues, 'name' | 'location'>,
  existing: T[],
): T[] {
  const { location } = candidate
  const name = normalizePlaceName(candidate.name)
  if (!name || !location) return []
  return existing.filter(
    (place) =>
      place.location &&
      name === normalizePlaceName(place.name) &&
      distanceMeters(location, place.location) <= 100,
  )
}
