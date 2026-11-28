import { describe, expect, it } from 'vitest'
import { tripDates, validateTripDraft } from '../../src/trips/trip-calendar'

const draft = {
  name: '  台南兩天  ',
  destination: '台南',
  startDate: '2026-12-01',
  endDate: '2026-12-02',
  timeZone: 'Asia/Taipei',
  coverUrl: '',
  description: '',
}

describe('私人旅程的日期設定', () => {
  it('以旅程的日曆日期保留跨時區顯示，名稱移除首尾空白', () => {
    expect(validateTripDraft(draft)).toMatchObject({
      ok: true,
      value: { name: '台南兩天', startDay: 20788, endDay: 20789, timeZone: 'Asia/Taipei' },
    })
    expect(tripDates(20788, 20789)).toEqual([
      { iso: '2026-12-01', label: '12月1日' },
      { iso: '2026-12-02', label: '12月2日' },
    ])
  })

  it('要求有效日曆日期、相符的先後順序及七天上限', () => {
    expect(validateTripDraft({ ...draft, startDate: '2026-02-30' })).toMatchObject({
      ok: false,
      field: 'startDate',
    })
    expect(validateTripDraft({ ...draft, endDate: '2026-11-30' })).toMatchObject({
      ok: false,
      field: 'endDate',
    })
    expect(validateTripDraft({ ...draft, endDate: '2026-12-08' })).toMatchObject({
      ok: false,
      field: 'endDate',
    })
  })

  it('拒絕無效的時區及不安全的封面網址', () => {
    expect(validateTripDraft({ ...draft, timeZone: 'Asia/TripSync' })).toMatchObject({
      ok: false,
      field: 'timeZone',
    })
    expect(
      validateTripDraft({ ...draft, coverUrl: 'http://example.test/photo.jpg' }),
    ).toMatchObject({ ok: false, field: 'coverUrl' })
  })
})
