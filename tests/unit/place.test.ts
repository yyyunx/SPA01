import { describe, expect, it } from 'vitest'
import { draftPlace, placeValues } from '../../src/places/PlaceEditor'
import {
  duplicatePlaces,
  parseOpeningIntervals,
  parsePlaceCoordinates,
} from '../../src/places/place'

describe('景點收藏', () => {
  it('將旅伴輸入的公開參考連結轉成可儲存的格式', () => {
    const draft = draftPlace({ name: '美術館', sourceUrl: 'HTTPS://example.org/a b' })
    expect(placeValues(draft).sourceUrl).toBe('https://example.org/a%20b')
    expect(() => placeValues({ ...draft, sourceUrl: 'https://account@example.org' })).toThrow(
      '來源連結',
    )
  })

  it('只有同名且鄰近的景點會提示可能重複', () => {
    const nearby = { id: 'nearby', name: ' Ａ 咖啡 ', location: { lat: 23.0002, lng: 120 } }
    const distant = { id: 'distant', name: 'A 咖啡', location: { lat: 23.02, lng: 120 } }
    const other = { id: 'other', name: 'B 咖啡', location: { lat: 23.0001, lng: 120 } }
    expect(
      duplicatePlaces({ name: 'a 咖啡', location: { lat: 23, lng: 120 } }, [
        nearby,
        distant,
        other,
      ]),
    ).toEqual([nearby])
    expect(duplicatePlaces({ name: 'A 咖啡', location: null }, [nearby])).toEqual([])
  })

  it('區分未知營業、休館和同日的兩段營業時間', () => {
    expect(parseOpeningIntervals('')).toBeNull()
    expect(parseOpeningIntervals('休息')).toEqual([])
    expect(parseOpeningIntervals('08:30–12:00, 13:00–17:30')).toEqual([
      [510, 720],
      [780, 1050],
    ])
    expect(() => parseOpeningIntervals('08:30–13:00, 12:00–17:30')).toThrow('重疊')
  })

  it('缺少座標時保留待定位，拒絕缺半或超出座標範圍', () => {
    expect(parsePlaceCoordinates('', '')).toBeNull()
    expect(parsePlaceCoordinates('0', '120.4252')).toEqual({ lat: 0, lng: 120.4252 })
    const draft = draftPlace({ name: '赤道附近', location: { lat: 0.0000001, lng: 23 } })
    expect(placeValues(draft).location).toEqual({ lat: 0.0000001, lng: 23 })
    expect(() => parsePlaceCoordinates('', '120.4252')).toThrow('緯度及經度')
    expect(() => parsePlaceCoordinates('180', '120.4252')).toThrow('座標範圍')
  })
})
