import { isSecureImageUrl } from '../lib/secure-image'

export interface TripDraft {
  name: string
  destination: string
  startDate: string
  endDate: string
  timeZone: string
  coverUrl: string
  description: string
}

export interface TripValues extends Omit<TripDraft, 'startDate' | 'endDate'> {
  startDay: number
  endDay: number
}

type DraftResult =
  { ok: true; value: TripValues } | { ok: false; field: keyof TripDraft; message: string }

const dayMilliseconds = 86_400_000
const shortestSupportedDate = '0001-01-01'

function parseCalendarDay(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value) || value < shortestSupportedDate) return null
  const millis = Date.parse(value + 'T00:00:00Z')
  if (!Number.isFinite(millis) || new Date(millis).toISOString().slice(0, 10) !== value)
    return null
  return millis / dayMilliseconds
}

function validLabel(value: string) {
  return value.length > 0 && [...value].length <= 80 && !/\p{Cc}/u.test(value)
}

function canonicalTimeZone(value: string) {
  if (!/^[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+){0,2}$/u.test(value)) return null

  try {
    return new Intl.DateTimeFormat('zh-TW', { timeZone: value }).resolvedOptions().timeZone
  } catch {
    return null
  }
}

export function tripDates(startDay: number, endDay: number) {
  return Array.from({ length: endDay - startDay + 1 }, (_, index) => {
    const date = new Date((startDay + index) * dayMilliseconds)
    return {
      iso: date.toISOString().slice(0, 10),
      label: date.getUTCMonth() + 1 + '月' + date.getUTCDate() + '日',
    }
  })
}

export function validateTripDraft(draft: TripDraft): DraftResult {
  const name = draft.name.trim()
  const destination = draft.destination.trim()
  const startDay = parseCalendarDay(draft.startDate)
  const endDay = parseCalendarDay(draft.endDate)
  const timeZone = canonicalTimeZone(draft.timeZone.trim())
  const coverUrl = draft.coverUrl.trim()
  const description = draft.description.trim()

  if (!validLabel(name))
    return { ok: false, field: 'name', message: '請輸入 1 至 80 字的旅程名稱。' }
  if (!validLabel(destination))
    return { ok: false, field: 'destination', message: '請輸入 1 至 80 字的目的地。' }
  if (startDay === null)
    return { ok: false, field: 'startDate', message: '請選擇有效的開始日期。' }
  if (endDay === null || endDay < startDay || endDay - startDay >= 7) {
    return { ok: false, field: 'endDate', message: '請選擇開始日之後或當天，旅程最多 7 天。' }
  }
  if (!timeZone)
    return { ok: false, field: 'timeZone', message: '請輸入 IANA 時區，例如 Asia/Taipei。' }
  if (coverUrl && !isSecureImageUrl(coverUrl)) {
    return { ok: false, field: 'coverUrl', message: '請輸入完整的 HTTPS 封面網址。' }
  }
  if ([...description].length > 600)
    return { ok: false, field: 'description', message: '行程說明最多 600 字。' }

  return {
    ok: true,
    value: { name, destination, startDay, endDay, timeZone, coverUrl, description },
  }
}
