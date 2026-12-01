import type { PlaceImportFields } from './place-import'

const mapHosts = new Set([
  'www.google.com',
  'google.com',
  'maps.google.com',
  'www.google.com.tw',
  'google.com.tw',
])
const decimal = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/u

export function readMapsLink(source: string): {
  fields: Partial<PlaceImportFields>
  warnings: string[]
} {
  const text = source.trim()
  if (text.length > 1024) throw new Error('來源連結不可超過 1024 字元。')
  let url: URL
  try {
    url = new URL(text)
    decodeURIComponent(url.search)
  } catch {
    throw new Error('連結格式或 UTF-8 編碼有誤，請修正原文。')
  }
  const short =
    url.hostname === 'maps.app.goo.gl' ||
    (url.hostname === 'goo.gl' && url.pathname.startsWith('/maps/'))
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    (!short && !mapHosts.has(url.hostname))
  )
    throw new Error('請使用不含帳密的 HTTPS Google Maps 連結。')
  const fields: Partial<PlaceImportFields> = { sourceUrl: text }
  if (
    short ||
    !/^\/maps\/search\/?$/u.test(url.pathname) ||
    url.searchParams.get('api') !== '1' ||
    !url.searchParams.get('query')?.trim()
  )
    return { fields, warnings: ['短連結或未知格式不會展開，請手動補上景點資訊。'] }
  if (
    url.searchParams.getAll('api').length !== 1 ||
    url.searchParams.getAll('query').length !== 1
  )
    throw new Error('搜尋參數重複，請修正原文。')
  const query = url.searchParams.get('query')!.trim()
  const parts = query.split(',').map((part) => part.trim())
  if (parts.length === 2 && parts.every((part) => decimal.test(part)))
    return {
      fields: { ...fields, latitude: parts[0], longitude: parts[1] },
      warnings: ['連結只提供座標，請手動補上景點名稱。'],
    }
  return {
    fields: { ...fields, name: query },
    warnings: ['名稱取自連結搜尋文字，請核對實際景點；未查詢外部網站。'],
  }
}
