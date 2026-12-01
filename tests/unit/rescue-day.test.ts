import { expect, it } from 'vitest'
import { rescuePlan } from '../../src/scheduling/rescue-plan'
import { composeRescueDay } from '../../src/scheduling/rescue-day'
import { evaluateDay } from '../../src/scheduling/manual-day'
import type { DayDraft, DayItem } from '../../src/scheduling/manual-day'

it('救援完整日程保留已完成原貌與未來固定活動，從持續錨點接上剩餘安排', () => {
  const location = { lat: 23, lng: 120 }
  const completed: DayItem = {
    id: 'done',
    name: '已完成展館',
    kind: 'visit',
    placeId: 'p1',
    location,
    start: 540,
    minutes: 30,
    opening: null,
    completed: true,
  }
  const lunch: DayItem = {
    id: 'lunch',
    name: '已訂午餐',
    kind: 'fixed',
    placeId: null,
    location,
    start: 720,
    minutes: 30,
    opening: null,
  }
  const future: DayItem = {
    id: 'future',
    name: '未來景點',
    kind: 'visit',
    placeId: 'p2',
    location,
    start: 780,
    minutes: 20,
    opening: null,
  }
  const original: DayDraft = {
    start: 540,
    end: 900,
    mode: 'walking',
    origin: { name: '原起點', location },
    destination: null,
    items: [completed, lunch, future],
    overrides: [],
  }
  const result = rescuePlan(
    original,
    [{ item: { ...future, start: null }, votes: 1, required: true }],
    [{ voterId: 'local-self', placeId: 'p2' }],
    { kind: 'delay', availableAt: 660 },
    { day: Date.UTC(2026, 11, 4) / 86400000, timeZone: 'Asia/Taipei', now: 600, location },
  )
  expect(result.canApply).toBe(true)
  const day = composeRescueDay(original, result)
  expect(day.items[0]).toEqual(completed)
  expect(day.start).toBe(540)
  expect(day.origin).toEqual(original.origin)
  expect(day.resume).toMatchObject({ afterId: 'done', at: 660, point: { location } })
  const rows = evaluateDay(day)
  expect(rows.canSave).toBe(true)
  expect(rows.rows.find(({ id }) => id === 'lunch')).toMatchObject({ starts: 720, ends: 750 })
  expect(rows.rows.find(({ id }) => id === 'future')).toBeDefined()
})
