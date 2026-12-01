import { expect, it } from 'vitest'
import { createItinerarySummary, itinerarySummaryText } from '../../src/sharing/itinerary-summary'
import { newDay } from '../../src/scheduling/day-store'
import { lineShareUrl } from '../../src/sharing/share-targets'

it('分享保留已儲存終點的最後交通與抵達時間', () => {
  const trip = {
    name: '回程安排',
    destination: '台南',
    startDay: 20791,
    endDay: 20791,
    timeZone: 'Asia/Taipei',
  }
  const draft = {
    ...newDay(),
    destination: { name: '飯店', location: null },
    items: [
      {
        id: 'lunch',
        name: '午餐',
        kind: 'fixed' as const,
        start: 600,
        minutes: 60,
        placeId: null,
        location: null,
        opening: null,
      },
    ],
    overrides: [{ from: 'lunch', to: 'destination', minutes: 30 }],
  }
  const summary = createItinerarySummary(
    trip,
    [{ day: 20791, timeZone: trip.timeZone, revision: 1, draft }],
    [20791],
  )
  expect(summary.days[0].destination).toEqual({
    name: '飯店',
    arrives: 690,
    travelMinutes: 30,
    travelSource: 'override',
  })
  expect(itinerarySummaryText(summary)).toContain('交通：手動 30 分鐘\n11:30 抵達 飯店')
})

it('行程分享只投影所選已存日期的必要安排，不帶入私人欄位或內部識別', () => {
  const trip = {
    name: '一起走走',
    destination: '台南',
    startDay: 20791,
    endDay: 20792,
    timeZone: 'Asia/Taipei',
    ownerId: 'private-owner',
    email: 'private@example.test',
    description: '私人備註',
    token: 'private-invite',
  }
  const days = [
    {
      day: 20791,
      timeZone: 'Asia/Taipei',
      revision: 4,
      email: 'private@example.test',
      draft: {
        ...newDay(),
        notes: '私人備註',
        items: [
          {
            id: 'private-fixed-id',
            placeId: null,
            name: '午餐訂位',
            kind: 'fixed' as const,
            minutes: 45,
            start: 600,
            location: null,
            opening: null,
          },
          {
            id: 'private-visit-id',
            placeId: 'private-place-id',
            name: '自己的展館',
            kind: 'visit' as const,
            minutes: 30,
            start: null,
            location: null,
            opening: null,
          },
        ],
        overrides: [{ from: 'private-fixed-id', to: 'private-visit-id', minutes: 15 }],
      },
    },
  ]
  expect(createItinerarySummary(trip, days, [20791])).toEqual({
    title: '一起走走',
    destination: '台南',
    timeZone: 'Asia/Taipei',
    days: [
      {
        date: '2026-12-04',
        mode: 'walking',
        items: [
          {
            name: '午餐訂位',
            starts: 600,
            ends: 645,
            fixed: true,
            completed: false,
            travelMinutes: 0,
            travelSource: 'omitted',
            hoursUnknown: false,
          },
          {
            name: '自己的展館',
            starts: 660,
            ends: 690,
            fixed: false,
            completed: false,
            travelMinutes: 15,
            travelSource: 'override',
            hoursUnknown: true,
          },
        ],
      },
    ],
  })
})

it('未選日期、重複、旅程範圍外或尚未儲存的日期不能被當成已發布內容', () => {
  const trip = {
    name: '自己的行程',
    destination: '台南',
    startDay: 20791,
    endDay: 20792,
    timeZone: 'Asia/Taipei',
  }
  const days = [{ day: 20791, timeZone: 'Asia/Taipei', revision: 1, draft: newDay() }]
  for (const selected of [[], [20791, 20791], [20790], [20792]]) {
    expect(() => createItinerarySummary(trip, days, selected)).toThrow(
      '請選取旅程範圍內已儲存的日期，且不可重複。',
    )
  }
})

it('來源時區不一致或已存內容存在硬性衝突時，拒絕產生看似有效的分享時間', () => {
  const trip = {
    name: '自己的行程',
    destination: '台南',
    startDay: 20791,
    endDay: 20791,
    timeZone: 'Asia/Taipei',
  }
  const record = { day: 20791, timeZone: 'Asia/Taipei', revision: 1, draft: newDay() }
  expect(() =>
    createItinerarySummary(trip, [{ ...record, timeZone: 'Asia/Tokyo' }], [20791]),
  ).toThrow('已儲存行程需要重新核對時間或時區。')
  const conflicting = {
    ...record,
    draft: {
      ...record.draft,
      items: [
        {
          id: 'fixed',
          placeId: null,
          name: '早於可用時間',
          kind: 'fixed' as const,
          start: 500,
          minutes: 30,
          location: null,
          opening: null,
        },
      ],
    },
  }
  expect(() => createItinerarySummary(trip, [conflicting], [20791])).toThrow(
    '已儲存行程需要重新核對時間或時區。',
  )
})

it('可分享文字明示旅程時區、固定活動及未知營業時間，不把手動交通稱為實測', () => {
  expect(
    itinerarySummaryText({
      title: '一起走走',
      destination: '台南',
      timeZone: 'Asia/Taipei',
      days: [
        {
          date: '2026-12-04',
          mode: 'walking',
          items: [
            {
              name: '午餐訂位',
              starts: 600,
              ends: 645,
              fixed: true,
              completed: false,
              travelMinutes: 0,
              travelSource: 'omitted',
              hoursUnknown: false,
            },
            {
              name: '自己的展館',
              starts: 660,
              ends: 690,
              fixed: false,
              completed: false,
              travelMinutes: 15,
              travelSource: 'override',
              hoursUnknown: true,
            },
          ],
        },
      ],
    }),
  ).toBe(
    'TripSync｜一起走走\n目的地：台南\n時間以 Asia/Taipei 為準\n\n2026-12-04｜步行\n10:00–10:45 午餐訂位（固定活動）\n交通：手動 15 分鐘\n11:00–11:30 自己的展館\n提醒：營業時間待確認\n\n此為已儲存行程副本，後續變更不會同步。',
  )
})

it('LINE 使用官方 HTTPS 入口及 UTF-8 百分比編碼，過長內容保留給複製而不截斷', () => {
  expect(lineShareUrl('台南 & 朋友\n😀')).toBe(
    'https://line.me/R/share?text=%E5%8F%B0%E5%8D%97%20%26%20%E6%9C%8B%E5%8F%8B%0A%F0%9F%98%80',
  )
  expect(() => lineShareUrl('')).toThrow('沒有可分享的內容。')
  expect(() => lineShareUrl('字'.repeat(1000))).toThrow('內容較長，請減少日期或複製完整摘要。')
})
