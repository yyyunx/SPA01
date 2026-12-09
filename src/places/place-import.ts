import { draftPlace, placeValues } from './PlaceEditor'
import { normalizePlaceName, placeCategories } from './place'
import { readMapsLink } from './maps-import'
import type { PlaceCategory, PlaceValues } from './place'

export interface PlaceImportFields {
  name: string
  category: string
  latitude: string
  longitude: string
  stayMinutes: string
  sourceUrl: string
  address: string
  mapsUrl: string
}
export interface PlaceImportRow {
  line: number
  fields: PlaceImportFields
  errors: string[]
  warnings: string[]
  value: PlaceValues | null
  syntaxErrors: string[]
  sourceWarnings?: string[]
}
interface CsvRecord {
  line: number
  cells: string[]
}

export function decodePlaceImportFile(bytes: Uint8Array): string {
  if (bytes.byteLength > 131072) throw new Error('匯入內容不可超過 128 KB。')
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new Error('請使用 UTF-8 編碼的 CSV 檔案。')
  }
}

function boundedRows(rows: PlaceImportRow[]) {
  if (!rows.length) throw new Error('請至少提供一個景點。')
  if (rows.length > 20) throw new Error('每批最多匯入 20 個景點，請分批處理。')
  return { errors: [], rows }
}

function initialFields(name = ''): PlaceImportFields {
  const base = draftPlace()
  return {
    name,
    category: base.category,
    latitude: '',
    longitude: '',
    stayMinutes: base.stayMinutes,
    sourceUrl: '',
    address: '',
    mapsUrl: '',
  }
}

function csvRecords(source: string): CsvRecord[] {
  const records: CsvRecord[] = []
  let cells: string[] = [],
    value = '',
    quoted = false,
    closed = false,
    touched = false
  let line = 1,
    firstLine = 1
  function field() {
    cells.push(value)
    value = ''
    closed = false
  }
  function record() {
    field()
    if (touched || cells.some((cell) => cell.trim())) records.push({ line: firstLine, cells })
    cells = []
    touched = false
  }
  for (let index = 0; index < source.length; index++) {
    const char = source[index]
    if (!/\s/u.test(char)) touched = true
    if (quoted) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          value += '"'
          index++
        } else {
          quoted = false
          closed = true
        }
      } else if (char === '\r' || char === '\n') {
        if (char === '\r' && source[index + 1] === '\n') index++
        value += '\n'
        line++
      } else value += char
    } else if (char === ',') field()
    else if (char === '\r' || char === '\n') {
      if (char === '\r' && source[index + 1] === '\n') index++
      record()
      line++
      firstLine = line
    } else if (closed) {
      if (char.trim()) throw new Error(`第 ${line} 列的 CSV 引號後有未分隔的內容。`)
    } else if (char === '"') {
      if (value.trim()) throw new Error(`第 ${line} 列的 CSV 引號位置有誤。`)
      value = ''
      quoted = true
    } else value += char
  }
  if (quoted) throw new Error(`第 ${firstLine} 列的 CSV 引號尚未關閉。`)
  record()
  return records
}

const csvColumns: Record<string, keyof PlaceImportFields> = {
  name: 'name',
  category: 'category',
  lat: 'latitude',
  lng: 'longitude',
  stayminutes: 'stayMinutes',
  sourceurl: 'sourceUrl',
  address: 'address',
  mapsurl: 'mapsUrl',
  景點名稱: 'name',
  名稱: 'name',
  分類: 'category',
  緯度: 'latitude',
  經度: 'longitude',
  停留分鐘: 'stayMinutes',
  來源: 'sourceUrl',
  地址: 'address',
  地圖連結: 'mapsUrl',
}

function previewRow(
  line: number,
  fields: PlaceImportFields,
  syntaxErrors: string[],
  sourceWarnings: string[] = [],
): PlaceImportRow {
  const errors = [...syntaxErrors]
  const warnings = ['營業時間待確認。', ...sourceWarnings]
  if (!fields.latitude.trim() && !fields.longitude.trim())
    warnings.unshift('待定位：尚未提供座標。')
  const categoryText = fields.category.trim().toLowerCase()
  const category =
    Object.entries(placeCategories).find(([, label]) => label === categoryText)?.[0] ??
    categoryText
  let value: PlaceValues | null = null
  if (!Object.hasOwn(placeCategories, category)) errors.push('請選擇有效的景點分類。')
  else {
    try {
      value = placeValues({ ...draftPlace(), ...fields, category: category as PlaceCategory })
    } catch (reason) {
      errors.push(reason instanceof Error ? reason.message : '請確認此列資料。')
    }
  }
  return {
    line,
    fields: Object.hasOwn(placeCategories, category) ? { ...fields, category } : fields,
    errors,
    warnings,
    syntaxErrors,
    ...(sourceWarnings.length ? { sourceWarnings } : {}),
    value: errors.length ? null : value,
  }
}

export function inspectPlaceImportRow(
  row: PlaceImportRow,
  existing: Pick<PlaceValues, 'name' | 'location'>[],
) {
  const result = previewRow(row.line, row.fields, row.syntaxErrors, row.sourceWarnings)
  const name = normalizePlaceName(result.fields.name)
  return {
    ...result,
    duplicate: Boolean(name && existing.some((place) => normalizePlaceName(place.name) === name)),
  }
}

export function parsePlaceImport(
  source: string,
  format: 'csv' | 'lines' | 'maps',
): { rows: PlaceImportRow[]; errors: string[] } {
  try {
    if (new TextEncoder().encode(source).byteLength > 131072)
      throw new Error('匯入內容不可超過 128 KB。')
    const text = source.replace(/^\uFEFF/u, '')
    if (format === 'maps')
      return boundedRows(
        text.split(/\r\n|\r|\n/u).flatMap((link, index) => {
          if (!link.trim()) return []
          try {
            const result = readMapsLink(link)
            return [
              previewRow(
                index + 1,
                { ...initialFields(), ...result.fields },
                [],
                result.warnings,
              ),
            ]
          } catch (reason) {
            return [
              previewRow(index + 1, initialFields(), [
                reason instanceof Error ? reason.message : '無法解析連結。',
              ]),
            ]
          }
        }),
      )
    if (format === 'lines')
      return boundedRows(
        text
          .split(/\r\n|\r|\n/u)
          .flatMap((name, index) =>
            name.trim() ? [previewRow(index + 1, initialFields(name), [])] : [],
          ),
      )
    if (format !== 'csv') throw new Error('請選擇有效的匯入格式。')
    const records = csvRecords(text)
    const header = records.shift()
    if (!header) throw new Error('請先貼上 CSV 內容。')
    const columns = header.cells.map((cell) => {
      const key = cell.trim().toLowerCase()
      if (!Object.hasOwn(csvColumns, key))
        throw new Error(`不支援的 CSV 欄位：${cell.trim() || '空白欄位'}。`)
      return csvColumns[key]
    })
    if (!columns.includes('name')) throw new Error('CSV 必須包含 name 欄位。')
    if (new Set(columns).size !== columns.length) throw new Error('CSV 欄位不可重複。')
    return boundedRows(
      records.map(({ line, cells }) => {
        const fields = initialFields()
        columns.forEach((column, index) => {
          const cell = cells[index] ?? ''
          if ((column === 'category' || column === 'stayMinutes') && !cell.trim()) return
          fields[column] = cell
        })
        return previewRow(
          line,
          fields,
          cells.length === columns.length ? [] : ['此列欄位數與 CSV 標頭不符，請修正原文。'],
        )
      }),
    )
  } catch (reason) {
    return { rows: [], errors: [reason instanceof Error ? reason.message : '無法解析匯入內容。'] }
  }
}
