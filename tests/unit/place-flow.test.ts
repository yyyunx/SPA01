import { describe, expect, it } from 'vitest'
import {
  applyMapsReference,
  applyUnlocatedAddress,
  draftPlace,
  movePlaceDraft,
  placeValues,
} from '../../src/places/place-draft'
import { coordinatesFromMapsLink, placeMapSearch } from '../../src/places/place-links'
import { visitWindowConflict } from '../../src/places/place'
import { evaluateDay } from '../../src/scheduling/manual-day'
import type { DayDraft } from '../../src/scheduling/manual-day'
import { projectDayPlaces } from '../../src/scheduling/place-visit'

const location = { lat: 22.67873, lng: 120.2969 }
const moved = { lat: 22.6, lng: 120.3 }
const share = 'https://maps.app.goo.gl/example'
const pinned = 'https://www.google.com/maps/place/蓮池潭/@22,120,14z/data=!3d22.67873!4d120.2969'

describe('景點定位與行程資料', () => {
  it('補地址可保留原分享連結，改用新地址則清除原有定位', () => {
    const draft = draftPlace({ name: '收藏景點', mapsUrl: share })
    const address = '高雄市左營區蓮潭路'
    expect(placeValues(applyUnlocatedAddress(draft, address))).toMatchObject({ address, mapsUrl: share, location: null })
    const located = { ...draft, address, latitude: String(location.lat), longitude: String(location.lng) }
    const updated = placeValues(applyUnlocatedAddress(located, '高雄市前金區中正四路'))
    expect(updated).toMatchObject({ location: null, address: '高雄市前金區中正四路' })
    expect(updated).not.toHaveProperty('mapsUrl')
  })
  it('保留原詳細連結並取出明示標記，忽略地圖視窗中心', () => {
    const place = placeValues(applyMapsReference(draftPlace(), pinned, '蓮池潭'))
    expect(place.location).toEqual(location)
    expect(placeMapSearch(place, '高雄').url).toBe(new URL(pinned).href)
    expect(
      coordinatesFromMapsLink('https://www.google.com/maps/place/蓮池潭/@22,120,14z'),
    ).toBeNull()
  })

  it('位置微調保留資料，跨地點移動要求核對舊地址和不透明分享連結', () => {
    const draft = draftPlace({
      name: '蓮池潭',
      address: '高雄市左營區蓮潭路',
      location,
      mapsUrl: share,
    })
    expect(movePlaceDraft(draft, { ...location, lat: 22.6788 }).mapsUrl).toBe(share)
    const changed = movePlaceDraft(draft, moved)
    expect(changed.locationReview).toMatchObject({ address: draft.address, mapsUrl: share })
    expect(placeValues(changed)).not.toHaveProperty('mapsUrl')
    expect(placeValues(changed)).not.toHaveProperty('address')
    expect(placeValues(changed).location).toEqual(moved)
  })

  it('已明知與新定位不同的連結不再用於導覽、純搜尋連結不覆蓋詳細連結', () => {
    const original = draftPlace({ name: '蓮池潭', location, mapsUrl: pinned })
    const changed = movePlaceDraft(original, moved)
    expect(changed.mapsUrl).toBe('')
    expect(changed.locationReview).toBeUndefined()
    const searchUrl = 'https://www.google.com/maps/search/?api=1&query=22.67873,120.2969'
    expect(placeValues(applyMapsReference(original, searchUrl)).mapsUrl).toBe(
      new URL(pinned).href,
    )
  })

  it('未來景點共用收藏座標與營業資訊，撤銷舊交通時間並保留已完成資料', () => {
    const day = Date.UTC(2026, 11, 4) / 86400000
    const item = {
      id: 'visit',
      placeId: 'one',
      name: '原展館',
      location,
      kind: 'visit' as const,
      opening: null,
      start: 600,
      minutes: 45,
    }
    const completed = { ...item, id: 'past', start: 540, minutes: 15, completed: true }
    const draft: DayDraft = {
      start: 540,
      end: 1080,
      mode: 'driving',
      origin: null,
      destination: null,
      items: [completed, item],
      overrides: [{ from: 'past', to: 'visit', minutes: 2 }],
    }
    const place = placeValues({
      ...draftPlace({ name: '新展館', location: moved }),
      hours: { ...draftPlace().hours, fri: '09:00–10:15' },
    })
    const projected = projectDayPlaces(draft, day, () => place)
    expect(projected.draft.items[0]).toBe(completed)
    expect(projected.draft.items[1]).toMatchObject({
      name: '新展館',
      location: moved,
      opening: [[540, 615]],
      minutes: 45,
    })
    expect(projected.draft.overrides).toEqual([])
    expect(evaluateDay(projected.draft).issues).toContainEqual(
      expect.objectContaining({ code: 'closed', itemId: 'visit' }),
    )
  })

  it('區分未知、尚未開門、已關門和跨過打烊', () => {
    expect(visitWindowConflict(null, 600, 630)).toBeNull()
    expect(visitWindowConflict([], 600, 630)).toBe('當天休息。')
    expect(visitWindowConflict([[600, 630]], 590, 610)).toBe('抵達時尚未營業。')
    expect(visitWindowConflict([[600, 630]], 630, 640)).toBe('抵達時已關門。')
    expect(visitWindowConflict([[600, 630]], 620, 640)).toBe('停留時間超過關門時間。')
    expect(visitWindowConflict([[600, 630]], 600, 630)).toBeNull()
  })
})
