import { describe, expect, it, vi } from 'vitest'
import { findPlaceCandidates } from '../../src/places/place-catalog'
import { googleMapsLink, placeMapSearch, placeSourceLink } from '../../src/places/place-links'
import { draftPlace, placeValues } from '../../src/places/PlaceEditor'
import { parsePlaceImport } from '../../src/places/place-import'

describe('景點外部連結與選填資料', () => {
  it('目錄回應中的腳本連結與越界座標不得進入候選連結和地圖', async () => {
    const row = ['test', '山 & 海', '高雄市', '鼓山區', 22, 120, 'nature', 'javascript:alert(1)']
    vi.stubGlobal('fetch', async () => Response.json({ rows: [
      row, [...row.slice(0, 4), 95, 120, 'nature', ''], null,
    ] }))
    try {
      const results = await findPlaceCandidates('山', '高雄市')
      expect(results).toHaveLength(1)
      expect(results[0]).toMatchObject({ name: '山 & 海', sourceUrl: '' })
      for (const url of ['data:text/html,test', 'javascript:alert(1)', 'https://a:b@example.org/', 'https://a\nb.org'])
        expect(placeSourceLink(url)).toBe('')
    } finally {
      vi.unstubAllGlobals()
    }
  })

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

  const lotusPond = {
    name: '蓮池潭風景區', location: { lat: 22.67873, lng: 120.2969 },
    sourceUrl: '', address: '高雄市左營區蓮潭路',
  }
  const oldCoordinates = 'https://www.google.com/maps/search/?api=1&query=22.67873%2C120.2969'

  it('優先直接使用景點分享連結，舊座標網址不會蓋過其他來源的分享連結', () => {
    const share = 'https://maps.app.goo.gl/AbC123'
    for (const links of [{ mapsUrl: share }, { mapsUrl: oldCoordinates, sourceUrl: share }]) {
      expect(placeMapSearch({ ...lotusPond, ...links }, '高雄')).toEqual({
        kind: 'details', url: share, coordinates: oldCoordinates,
      })
    }
    expect(googleMapsLink('https://maps.google.com/?cid=3545450935484072529'))
      .toBe('https://maps.google.com/maps?cid=3545450935484072529')
  })

  it('使用 Google 文件範例中的既有 Place ID，並以景點名稱作為 query', () => {
    const id = 'ChIJ3S-JXmauEmsRUcIaWtf4MzE'
    const url = 'https://www.google.com/maps/search/?api=1&query=Opera&query_place_id=' + id
    const place = { name: 'Sydney Opera House', location: null, sourceUrl: url }
    const existing = placeMapSearch(place, 'Sydney')
    expect(existing).toMatchObject({ kind: 'details' })
    expect(new URL(existing.url!).searchParams.get('query')).toBe(place.name)
    expect(new URL(existing.url!).searchParams.get('query_place_id')).toBe(id)
    const untrusted = placeMapSearch({ ...place, sourceUrl: url + '&query_place_id=duplicate' }, 'Sydney')
    expect(untrusted.kind).toBe('search')
    expect(new URL(untrusted.url!).searchParams.has('query_place_id')).toBe(false)
  })

  it('以名稱與完整地址搜尋，將舊座標保留為備援並正確編碼', () => {
    for (const mapsUrl of [oldCoordinates, 'https://www.google.com/maps/place/22.67873,120.2969',
      'javascript:alert(1)']) {
      const search = placeMapSearch({ ...lotusPond, mapsUrl }, '高雄')
      expect(search).toMatchObject({ kind: 'address', coordinates: oldCoordinates })
      expect(new URL(search.url!).searchParams.get('query')).toBe('蓮池潭風景區,高雄市左營區蓮潭路')
    }
    const encoded = placeMapSearch({ ...lotusPond, name: '展館 A&B #2' }, '高雄')
    expect(new URL(encoded.url!).searchParams.get('query')).toBe('展館 A&B #2,高雄市左營區蓮潭路')
  })

  it('無地址的舊景點使用旅程目的地，無名稱時才使用純座標', () => {
    const search = placeMapSearch({ name: '安平古堡', location: null, sourceUrl: '' }, ' 台南 ')
    expect(search.kind).toBe('search')
    expect(new URL(search.url!).searchParams.get('query')).toBe('安平古堡,台南')
    expect(placeMapSearch({ ...lotusPond, address: undefined, name: '22.67873,120.2969' }, '高雄')).toEqual({
      kind: 'coordinates', url: oldCoordinates, coordinates: oldCoordinates,
    })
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
