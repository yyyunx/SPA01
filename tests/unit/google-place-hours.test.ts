import { describe, expect, it } from 'vitest'
import { googleOpeningForVisit } from '../../src/places/google-place-hours'

const day = (iso: string) => Date.parse(iso) / 86400000
const mon = day('2026-12-14')
const now = Date.parse('2026-12-13T18:00:00Z')
const at = (day: number, hour: number, minute = 0) => ({ day, hour, minute })

describe('Google Maps 停留日營業時間', () => {
  it('優先使用七日內的特殊營業時間，七日後採用一般營業時間', () => {
    const place = {
      utcOffsetMinutes: 480,
      regularOpeningHours: { periods: [{ open: at(1, 9), close: at(1, 17) }] },
      currentOpeningHours: { periods: [{ open: at(1, 12), close: at(1, 14) }] },
    }
    expect(googleOpeningForVisit(place, mon, now)).toEqual([[720, 840]])
    expect(googleOpeningForVisit(place, mon + 7, now)).toEqual([[540, 1020]])
    expect(googleOpeningForVisit(place, mon + 1, now)).toEqual([])
  })

  it('跨週的深夜營業分配到兩天，區別週末休息與資料未知', () => {
    const place = { regularOpeningHours: { periods: [{ open: at(6, 22), close: at(0, 2) }] } }
    expect(googleOpeningForVisit(place, mon - 2)).toEqual([[1320, 1440]])
    expect(googleOpeningForVisit(place, mon - 1)).toEqual([[0, 120]])
    expect(googleOpeningForVisit(place, mon)).toEqual([])
    expect(googleOpeningForVisit({}, mon)).toBeNull()
  })

  it('處理全年無休及標示歇業的景點', () => {
    const place = { regularOpeningHours: { periods: [{ open: at(0, 0) }] } }
    expect(googleOpeningForVisit(place, mon)).toEqual([[0, 1440]])
    expect(googleOpeningForVisit({ ...place, businessStatus: 'CLOSED_PERMANENTLY' }, mon)).toEqual([])
  })
})
