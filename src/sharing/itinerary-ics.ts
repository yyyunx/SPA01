import { calendarInstant } from '../scheduling/itinerary-timezone'
import type { ItinerarySummary } from './itinerary-summary'

export type CalendarKeys = Record<string, { uid: string; revision: number }[]>
export async function calendarUid(tripId: string, itemId: string) {
  const hash = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(JSON.stringify([tripId, itemId])),
  )
  return (
    [...new Uint8Array(hash)].map((part) => part.toString(16).padStart(2, '0')).join('') +
    '@tripsync.invalid'
  )
}
function escaped(text: string) {
  return text
    .replace(/\\/gu, '\\\\')
    .replace(/\r\n|\r|\n/gu, '\\n')
    .replace(/;/gu, '\\;')
    .replace(/,/gu, '\\,')
}
function stamp(value: Date) {
  return value
    .toISOString()
    .replace(/[-:]/gu, '')
    .replace(/\.\d{3}/u, '')
}
function folded(line: string) {
  const result: string[] = []
  let part = '',
    count = 0
  for (const char of line) {
    const size = new TextEncoder().encode(char).length
    if (count + size > 75) {
      result.push(part)
      part = ' '
      count = 1
    }
    part += char
    count += size
  }
  result.push(part)
  return result.join('\r\n')
}
export function createItineraryIcs(
  summary: ItinerarySummary,
  keys: CalendarKeys,
  now = new Date(),
): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//TripSync//Itinerary//ZH-TW',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escaped(summary.title)}`,
    `X-WR-TIMEZONE:${summary.timeZone}`,
  ]
  for (const day of summary.days) {
    const date = Date.parse(`${day.date}T00:00:00Z`) / 86400000
    day.items.forEach((item, index) => {
      const key = keys[day.date]?.[index]
      if (
        !key ||
        !/^[0-9a-f]{64}@tripsync\.invalid$/u.test(key.uid) ||
        !Number.isSafeInteger(key.revision) ||
        key.revision < 1
      )
        throw new Error('行事曆來源識別有誤，請重新預覽。')
      const start = calendarInstant(date, item.starts, summary.timeZone),
        end = calendarInstant(date, item.ends, summary.timeZone)
      if (start === null || end === null || start >= end)
        throw new Error('時區切換時間無法唯一解析，請先調整行程。')
      lines.push(
        'BEGIN:VEVENT',
        `UID:${key.uid}`,
        `DTSTAMP:${stamp(now)}`,
        `SEQUENCE:${key.revision}`,
        `DTSTART:${stamp(new Date(start))}`,
        `DTEND:${stamp(new Date(end))}`,
        `SUMMARY:${escaped(item.name)}`,
        `DESCRIPTION:${escaped(summary.title + '\n時間以 ' + summary.timeZone + ' 為準' + (item.hoursUnknown ? '\n營業時間待確認' : ''))}`,
        'END:VEVENT',
      )
    })
  }
  return [...lines, 'END:VCALENDAR'].map(folded).join('\r\n') + '\r\n'
}
