import { describe, expect, it } from 'vitest'
import { googleMapsLink, placeMapSearch } from '../../src/places/place-links'
import { draftPlace, placeValues } from '../../src/places/PlaceEditor'
import { parsePlaceImport } from '../../src/places/place-import'

describe('景點外部連結與選填資料', () => {
  it('僅接受符合格式的 HTTPS Google Maps 網址', () => {
    for (const safe of ['https://maps.app.goo.gl/AbC123', 'https://goo.gl/maps/abc',
      'https://maps.google.com/maps?q=高雄', 'https://www.google.com.tw/maps/place/Kaohsiung']) {
      expect(googleMapsLink(safe)).toBeTruthy()
    }
    for (const unsafe of ['javascript:alert(1)', 'https://google.com.evil.net/maps/place/1',
      'https://www.google.com@evil.net/maps', 'https://www.google.com/url?q=phish',
      'https://www.google.com/maps/../url?q=phish', 'https://maps.app.goo.gl/redirect/next',
      'http://www.google.com/maps', 'https://www.google.com:8080/maps']) {
      expect(googleMapsLink(unsafe)).toBe('')
    }
  })

  it('使用安全的顯式連結或座標，缺少座標時用名稱與地址搜尋', () => {
    const place = { name: '蓮池潭', location: { lat: 22.67873, lng: 120.2969 }, sourceUrl: '',
      address: '高雄市左營區蓮潭路', mapsUrl: 'https://maps.app.goo.gl/AbC123' }
    expect(placeMapSearch(place)).toEqual({ url: place.mapsUrl, kind: 'provided' })
    const coordinates = placeMapSearch({ ...place, mapsUrl: '' })
    expect(coordinates.kind).toBe('coordinates')
    expect(new URL(coordinates.url).searchParams.get('query')).toBe('22.67873,120.2969')
    const search = placeMapSearch({ ...place, mapsUrl: 'javascript:alert(1)', location: null })
    expect(search.kind).toBe('search')
    expect(new URL(search.url).searchParams.get('query')).toBe('蓮池潭 高雄市左營區蓮潭路')
  })

  it('舊景點可重讀，批次資料保留地址並拒絕假冒 Google 的連結', () => {
    expect(placeValues({ ...draftPlace(), name: '舊景點' })).not.toHaveProperty('address')
    const { rows } = parsePlaceImport(
      '名稱,地址,地圖連結\n駁二,高雄市鹽埕區大勇路1號,https://maps.app.goo.gl/abc\n另一地點,,https://google.com.evil.net/maps',
      'csv',
    )
    expect(rows[0].value).toMatchObject({
      address: '高雄市鹽埕區大勇路1號', mapsUrl: 'https://maps.app.goo.gl/abc',
    })
    expect(rows[1].value).toBeNull()
  })
})
