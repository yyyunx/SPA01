import { afterEach, expect, it, vi } from 'vitest'
import { previewGoogleTravel } from '../../src/scheduling/google-travel-preview'
import type { DayDraft, DayItem } from '../../src/scheduling/manual-day'
import type { LocalSchedulePlace } from '../../src/scheduling/schedule-preview'

vi.mock('../../src/places/google-place-hours', () => ({ googleHoursEnabled: false }))
afterEach(() => vi.unstubAllGlobals())

const taipei = { lat: 25.04, lng: 121.54 }
const newTaipei = { lat: 25.01, lng: 121.46 }
const day = Date.UTC(2026, 11, 17) / 86400000
const now = Date.parse('2026-12-17T00:30:00Z')
const zone = 'Asia/Taipei'
function stop(id: string, location: DayItem['location'], start: number): DayItem {
  return { id, placeId: id, name: id, location, start, kind: 'visit', opening: null, minutes: 60 }
}
const draft: DayDraft = {
  start: 540, end: 780, mode: 'driving', origin: null, destination: null,
  items: [stop('museum', taipei, 540), stop('cafe', null, 600), stop('market', newTaipei, 660)],
  overrides: [{ from: 'museum', to: 'cafe', minutes: 0 }, { from: 'cafe', to: 'market', minutes: 0 }],
}
const places: LocalSchedulePlace[] = [{
  id: 'cafe', name: '咖啡店', category: 'food', address: '台北市大安區', location: null,
  sourceUrl: '', notes: '', stayMinutes: 60, mustVisit: false,
  hours: { mon: null, tue: null, wed: null, thu: null, fri: null, sat: null, sun: null },
}]

it('按縣市與日期查詢，室內、只有地址的景點及跨縣市景點都按抵達時段配對', async () => {
  const fetcher = vi.fn(async (url: URL) => {
    expect(url.hostname).toBe('api.open-meteo.com')
    expect(url.searchParams.get('start_date')).toBe(url.searchParams.get('end_date'))
    expect(url.searchParams.get('timezone')).toBe(zone)
    const date = url.searchParams.get('start_date')
    const isTaipei = url.searchParams.get('latitude') === '25.04'
    return Response.json({ hourly: {
      time: [1, 2, 3].map((hour) => Date.parse(date + 'T0' + hour + ':00:00Z') / 1000),
      temperature_2m: isTaipei ? [21, 22, 23] : [15, 16, 17],
      precipitation_probability: [10, 65, 30],
      weather_code: [0, 61, 3],
    } })
  })
  vi.stubGlobal('fetch', fetcher)

  const check = (date: number) => previewGoogleTravel(draft, places, date, zone, new AbortController().signal, now)
  const initial = await check(day)
  expect(initial.weather.map(({ county, hour }) => [county, hour?.temperature, hour?.percent])).toEqual([
    ['臺北市', 21, 10], ['臺北市', 22, 65], ['新北市', 17, 30],
  ])
  expect(initial.counties.map(({ source }) => source)).toEqual(['Open-Meteo', 'Open-Meteo'])
  expect(fetcher).toHaveBeenCalledTimes(2)
  await check(day)
  expect(fetcher).toHaveBeenCalledTimes(2)
  await check(day + 1)
  expect(fetcher).toHaveBeenCalledTimes(4)
  const farFuture = await check(day + 16)
  expect(farFuture.counties[0].unavailable).toContain('超出預報範圍')
  expect(fetcher).toHaveBeenCalledTimes(4)
})

it('保留天氣 API 失敗原因，且下一次查詢可以重試', async () => {
  const fetcher = vi.fn(async () => new Response(null, { status: 429 }))
  vi.stubGlobal('fetch', fetcher)
  const check = () => previewGoogleTravel(draft, places, day + 2, zone, new AbortController().signal, now)
  const result = await check()
  expect(result.counties.every(({ unavailable }) => unavailable?.includes('查詢額度暫時用完'))).toBe(true)
  expect(result.weather.every(({ hour }) => !hour)).toBe(true)
  await check()
  expect(fetcher).toHaveBeenCalledTimes(4)
})
