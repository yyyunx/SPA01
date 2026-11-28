import { describe, expect, it } from 'vitest'
import { calendarInstant } from '../../src/scheduling/itinerary-timezone'

const epochDay = (iso: string) => Date.parse(iso + 'T00:00:00Z') / 86400000

describe('旅程當地日期與時區', () => {
  it('當地時間換成正確 UTC，午夜仍以次日當地日期換算', () => {
    const day = epochDay('2026-03-08')
    expect(calendarInstant(day, 210, 'America/New_York')).toBe(Date.parse('2026-03-08T07:30:00Z'))
    expect(calendarInstant(day, 1440, 'Asia/Taipei')).toBe(Date.parse('2026-03-08T16:00:00Z'))
  })

  it('夏令時間跳過及重覆的當地時間不任意採用某個 UTC 時間', () => {
    expect(calendarInstant(epochDay('2026-03-08'), 150, 'America/New_York')).toBeNull()
    expect(calendarInstant(epochDay('2026-11-01'), 90, 'America/New_York')).toBeNull()
  })
})
