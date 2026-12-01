import { expect, it } from 'vitest'
import {
  decodePlaceImportFile,
  inspectPlaceImportRow,
  parsePlaceImport,
} from '../../src/places/place-import'

it('CSV 預覽保留中文、引號與使用者座標，缺少位置及營業資訊不補造', () => {
  const source =
    '\ufeffname,category,lat,lng,stayMinutes,sourceUrl\r\n"展館,甲",culture,23,120,30,https://example.test/museum\r\n"阿""美餐廳",,,,,\r\n'
  const preview = parsePlaceImport(source, 'csv')
  expect(preview.errors).toEqual([])
  expect(preview.rows).toHaveLength(2)
  expect(preview.rows[0]).toMatchObject({
    line: 2,
    errors: [],
    value: {
      name: '展館,甲',
      category: 'culture',
      location: { lat: 23, lng: 120 },
      stayMinutes: 30,
      sourceUrl: 'https://example.test/museum',
      hours: { mon: null, fri: null },
    },
  })
  expect(preview.rows[1]).toMatchObject({
    line: 3,
    errors: [],
    value: {
      name: '阿"美餐廳',
      category: 'other',
      location: null,
      stayMinutes: 45,
      sourceUrl: '',
      hours: { mon: null, tue: null, wed: null, thu: null, fri: null, sat: null, sun: null },
    },
  })
  expect(preview.rows[1].warnings).toContain('待定位：尚未提供座標。')
  expect(preview.rows[1].warnings).toContain('營業時間待確認。')
})

it('中文 CSV 欄位與分類可直接預覽，不需要改寫成程式代碼', () => {
  const result = parsePlaceImport(
    '景點名稱,分類,緯度,經度,停留分鐘,來源\n自己的公園,自然戶外,23,120,60,https://example.test/park',
    'csv',
  )
  expect(result.errors).toEqual([])
  expect(result.rows[0]).toMatchObject({
    errors: [],
    value: {
      name: '自己的公園',
      category: 'nature',
      location: { lat: 23, lng: 120 },
      stayMinutes: 60,
    },
  })
})

it('已接受的分類文字會正規化為預覽選單值，避免有效分類呈現為空白', () => {
  const preview = parsePlaceImport(
    'name,category\n自己的展館, CULTURE \n自己的公園,自然戶外',
    'csv',
  )
  expect(preview.rows.map((row) => row.fields.category)).toEqual(['culture', 'nature'])
})

it.each(['constructor', '__proto__'])(
  'CSV 不把未支援的 %s 欄位當成有效欄位或默默忽略',
  (column) => {
    const preview = parsePlaceImport(`name,${column}\n自己的展館,不應忽略`, 'csv')
    expect(preview.rows).toEqual([])
    expect(preview.errors).toHaveLength(1)
    expect(preview.errors[0]).toContain('不支援的 CSV 欄位')
  },
)

it('多行文字保留原列號與中文名稱，略過空白行且不假設景點位置或營業時間', () => {
  const preview = parsePlaceImport('\n  自己的展館  \r\n\r\n自己的公園\n', 'lines')
  expect(preview.errors).toEqual([])
  expect(preview.rows).toHaveLength(2)
  expect(preview.rows[0]).toMatchObject({
    line: 2,
    value: { name: '自己的展館', location: null },
  })
  expect(preview.rows[1]).toMatchObject({
    line: 4,
    value: { name: '自己的公園', hours: { fri: null } },
  })
})

it.each(['lines', 'csv'] as const)('%s 每批最多二十筆，不可靜默截斷超額資料', (format) => {
  const names = Array.from({ length: 21 }, (_, index) => `自己的景點${index + 1}`)
  const source = (rows: string[]) => `${format === 'csv' ? 'name\n' : ''}${rows.join('\n')}`
  expect(parsePlaceImport(source(names.slice(0, 20)), format).rows).toHaveLength(20)
  expect(parsePlaceImport(source(names), format)).toEqual({
    rows: [],
    errors: ['每批最多匯入 20 個景點，請分批處理。'],
  })
})

it('CSV 檔案只接受真實 UTF-8，拒絕破損編碼與過大檔案', () => {
  expect(decodePlaceImportFile(new TextEncoder().encode('\ufeffname\n自己的展館'))).toBe(
    'name\n自己的展館',
  )
  expect(() => decodePlaceImportFile(new Uint8Array([0xff, 0xfe, 0x4e, 0x00]))).toThrow('UTF-8')
  expect(() => decodePlaceImportFile(new Uint8Array(131073))).toThrow('128 KB')
})

it('空白與只有標頭的內容不可成為可匯入批次，貼上內容也有容量界線', () => {
  expect(parsePlaceImport(' \r\n', 'lines')).toEqual({
    rows: [],
    errors: ['請至少提供一個景點。'],
  })
  expect(parsePlaceImport('name\n', 'csv')).toEqual({
    rows: [],
    errors: ['請至少提供一個景點。'],
  })
  expect(parsePlaceImport('字'.repeat(44000), 'lines')).toEqual({
    rows: [],
    errors: ['匯入內容不可超過 128 KB。'],
  })
})

it('修正預覽列後重驗欄位，名稱相同而座標不同或未知仍需明確確認', () => {
  const row = parsePlaceImport('自己的公園', 'lines').rows[0]
  const existing = [{ name: ' 自己的公園 ', location: { lat: 24, lng: 121 } }]
  const corrected = inspectPlaceImportRow(
    { ...row, fields: { ...row.fields, latitude: '23', longitude: '120', category: 'nature' } },
    existing,
  )
  expect(corrected).toMatchObject({
    errors: [],
    duplicate: true,
    value: { category: 'nature', location: { lat: 23, lng: 120 } },
  })
  expect(inspectPlaceImportRow(row, existing).duplicate).toBe(true)
  expect(
    inspectPlaceImportRow(
      { ...row, fields: { ...row.fields, latitude: '91', longitude: '120' } },
      [],
    ).value,
  ).toBeNull()
  expect(
    inspectPlaceImportRow({ ...row, fields: { ...row.fields, latitude: '23' } }, []).value,
  ).toBeNull()
  expect(
    inspectPlaceImportRow({ ...row, fields: { ...row.fields, stayMinutes: '0' } }, []).value,
  ).toBeNull()
})

it('CSV 結構錯誤不會靜默丟欄位，逐列內容錯誤保留可修正的原資料', () => {
  expect(parsePlaceImport('name,名稱\n甲,乙', 'csv').errors).toEqual(['CSV 欄位不可重複。'])
  expect(parsePlaceImport('name\n"未關閉', 'csv').errors[0]).toContain('引號尚未關閉')
  expect(parsePlaceImport('name\n"甲"乙', 'csv').errors[0]).toContain('引號後有未分隔')
  const preview = parsePlaceImport(
    'name,lat,lng,stayMinutes,sourceUrl\n甲,23,120,30,https://example.test\n乙,23,120,30,https://example.test,多餘\n丙,23,,30,\n丁,,,0,\n戊,,,30,javascript:alert(1)',
    'csv',
  )
  expect(preview.errors).toEqual([])
  expect(preview.rows[0].errors).toEqual([])
  expect(preview.rows.slice(1).every((row) => row.value === null && row.errors.length > 0)).toBe(
    true,
  )
  expect(preview.rows[1].syntaxErrors).toEqual(['此列欄位數與 CSV 標頭不符，請修正原文。'])
})
