import { expect, it } from 'vitest'
import { inspectPlaceImportRow, parsePlaceImport } from '../../src/places/place-import'

it('Maps 搜尋連結只預填明示文字與來源，不推測位置或營業時間', () => {
  const url =
    'https://www.google.com/maps/search/?api=1&query=%E5%8F%B0%E5%8D%97%E5%B1%95%E9%A4%A8'
  const result = parsePlaceImport(url, 'maps')
  expect(result.errors).toEqual([])
  expect(result.rows[0]).toMatchObject({
    value: { name: '台南展館', sourceUrl: url, location: null, hours: { mon: null } },
  })
  expect(result.rows[0].warnings.join(' ')).toContain('搜尋文字')
})

it('座標連結必須補名稱，超出範圍仍可在預覽修正', () => {
  const row = parsePlaceImport('https://www.google.com/maps/search/?api=1&query=91%2C120', 'maps')
    .rows[0]
  expect(row.fields).toMatchObject({ name: '', latitude: '91', longitude: '120' })
  expect(row.value).toBeNull()
  const fixed = inspectPlaceImportRow(
    { ...row, fields: { ...row.fields, name: '自己的位置', latitude: '23' } },
    [],
  )
  expect(fixed.value).toMatchObject({ name: '自己的位置', location: { lat: 23, lng: 120 } })
})

it.each([
  'https://maps.app.goo.gl/example',
  'https://www.google.com/maps/place/example/@23,120,17z',
])('短連結與未知格式不展開或把地圖中心冒充座標：%s', (url) => {
  const row = parsePlaceImport(url, 'maps').rows[0]
  expect(row.fields).toMatchObject({ name: '', latitude: '', longitude: '', sourceUrl: url })
  expect(row.warnings.join(' ')).toContain('手動')
  const fixed = inspectPlaceImportRow(
    { ...row, fields: { ...row.fields, name: '自己填寫的景點' } },
    [],
  )
  expect(fixed.value).toMatchObject({ location: null })
  expect(fixed.warnings.join(' ')).toContain('手動')
})

it.each([
  'http://www.google.com/maps/search/?api=1&query=x',
  'https://www.google.com.evil.test/maps/search/?api=1&query=x',
  'https://user@www.google.com/maps/search/?api=1&query=x',
  'https://www.google.com/maps/search/?api=1&query=%FF',
  'https://www.google.com/maps/search/?api=1&query=x&query=y',
])('不接受不安全、編碼錯誤或歧義來源：%s', (url) => {
  const row = parsePlaceImport(url, 'maps').rows[0]
  expect(row.value).toBeNull()
  expect(row.errors.length).toBeGreaterThan(0)
})
