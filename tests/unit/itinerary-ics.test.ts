import { expect, it } from 'vitest'
import { calendarUid, createItineraryIcs } from '../../src/sharing/itinerary-ics'

it('事件 UID 維持穩定且不包含原始旅程或活動識別', async () => {
  const first = await calendarUid('private-trip', 'private-item')
  expect(first).toBe(await calendarUid('private-trip', 'private-item'))
  expect(first).toMatch(/^[a-f0-9]{64}@tripsync\.invalid$/u)
  expect(first).not.toContain('private')
  expect(first).not.toBe(await calendarUid('another-trip', 'private-item'))
})

const uid = 'a'.repeat(64) + '@tripsync.invalid'
const summary = {
  title: '臺南行程',
  destination: '臺南',
  timeZone: 'Asia/Taipei',
  days: [
    {
      date: '2026-12-04',
      mode: 'walking' as const,
      items: [
        {
          name: '午餐,訂位;\\測試\n第二行',
          starts: 1410,
          ends: 1440,
          fixed: true,
          completed: false,
          travelMinutes: 0,
          travelSource: 'omitted' as const,
          hoursUnknown: false,
        },
      ],
    },
  ],
}

it('ICS 使用旅程時區換 UTC、跨午夜、跳脫與穩定不含內部 ID 的 UID', () => {
  const value = createItineraryIcs(
    summary,
    { '2026-12-04': [{ uid, revision: 3 }] },
    new Date('2026-12-01T00:00:00Z'),
  )
  expect(value).toContain('DTSTART:20261204T153000Z\r\nDTEND:20261204T160000Z')
  expect(value.replace(/\r\n[ \t]/gu, '')).toContain(`UID:${uid}`)
  expect(value).toContain('SUMMARY:午餐\\,訂位\\;\\\\測試\\n第二行')
  expect(value).toContain('SEQUENCE:3')
  const changed = createItineraryIcs(
    {
      ...summary,
      days: [{ ...summary.days[0], items: [{ ...summary.days[0].items[0], starts: 1380 }] }],
    },
    { '2026-12-04': [{ uid, revision: 4 }] },
  )
  expect(changed.replace(/\r\n[ \t]/gu, '')).toContain(`UID:${uid}`)
})
it('長繁中每個實體行不超過75個 UTF-8位元組，且未切開字元', () => {
  const text = createItineraryIcs(
    { ...summary, title: '繁體中文'.repeat(40) },
    { '2026-12-04': [{ uid, revision: 1 }] },
  )
  for (const line of text.split('\r\n'))
    expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75)
  expect(text.replace(/\r\n /gu, '')).toContain('繁體中文'.repeat(40))
})
it('日光節約時區正確換算，無法唯一解析的當地時間拒絕輸出', () => {
  const day = {
    ...summary.days[0],
    date: '2026-07-04',
    items: [{ ...summary.days[0].items[0], starts: 540, ends: 600 }],
  }
  expect(
    createItineraryIcs(
      { ...summary, timeZone: 'America/New_York', days: [day] },
      { '2026-07-04': [{ uid, revision: 1 }] },
    ),
  ).toContain('DTSTART:20260704T130000Z')
  expect(() =>
    createItineraryIcs(
      {
        ...summary,
        timeZone: 'America/New_York',
        days: [
          { ...day, date: '2026-03-08', items: [{ ...day.items[0], starts: 150, ends: 180 }] },
        ],
      },
      { '2026-03-08': [{ uid, revision: 1 }] },
    ),
  ).toThrow('時區')
})
