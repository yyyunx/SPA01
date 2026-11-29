import { describe, expect, it } from 'vitest'
import { rescuePlan } from '../../src/scheduling/rescue-plan'
import type { RescueEvent } from '../../src/scheduling/rescue-plan'
import type { ScheduleCandidate } from '../../src/scheduling/greedy-schedule'
import { evaluateDay } from '../../src/scheduling/manual-day'
import type { DayDraft, DayItem } from '../../src/scheduling/manual-day'

const location = { lat: 23, lng: 120 }
const date = { day: Math.floor(Date.UTC(2026, 11, 4) / 86400000), timeZone: 'Asia/Taipei' }
function stop(id: string, start: number, kind: 'fixed' | 'visit' = 'visit'): DayItem {
  return {
    id,
    name: id,
    kind,
    placeId: kind === 'fixed' ? null : id,
    location,
    start,
    minutes: 30,
    opening: null,
  }
}
const completed = { ...stop('finished', 540), completed: true }
const active = stop('active', 570)
const future = stop('museum', 620)
const fixed = stop('reserved', 720, 'fixed')
const saved: DayDraft = {
  start: 540,
  end: 900,
  mode: 'walking',
  origin: null,
  destination: null,
  overrides: [],
  items: [completed, active, future, fixed],
}
const candidate: ScheduleCandidate = {
  item: { ...future, start: null },
  votes: 1,
  required: false,
}
const common = { now: 580, location, activeItemId: active.id, ...date }

describe('Trip Rescue 共用事件排程', () => {
  it('換了目前位置錨點後，不把原出發地的覆寫套到新位置', () => {
    const old = {
      ...saved,
      origin: { name: '舊出發地', location },
      overrides: [{ from: 'origin', to: future.id, minutes: 0 }],
    }
    const result = rescuePlan(
      old,
      [candidate],
      [],
      { kind: 'delay', availableAt: 600 },
      { ...common, location: { lat: 23.005, lng: 120 } },
    )
    expect(result.plan.evaluation.rows.find(({ id }) => id === future.id)?.transit).toMatchObject(
      { source: 'estimate', minutes: 14 },
    )
  })

  it.each([
    { kind: 'delay', availableAt: 650 },
    { kind: 'early-finish', finishedAt: 580 },
    { kind: 'closure', itemIds: ['museum'] },
    { kind: 'cancel', itemIds: ['museum'] },
    { kind: 'rain', itemIds: ['museum'], until: 690 },
    { kind: 'traffic', overrides: [{ from: 'origin', to: 'museum', minutes: 40 }] },
  ] satisfies RescueEvent[])('轉換 $kind，保留已過與固定安排並以真實錨點重算', (event) => {
    const result = rescuePlan(
      saved,
      [candidate],
      [{ placeId: 'museum', voterId: '本人' }],
      event,
      common,
    )
    expect(result.prefix).toEqual([completed, active])
    expect(result.plan.draft.items.find(({ id }) => id === 'reserved')).toEqual(fixed)
    expect(result.plan.draft.items.some(({ id }) => id === 'active')).toBe(false)
    expect(result.plan.evaluation.canSave).toBe(true)
    if (event.kind === 'closure' || event.kind === 'cancel') {
      expect(result.plan.draft.items.some(({ id }) => id === 'museum')).toBe(false)
      expect(result.difference.changes).toContainEqual(
        expect.objectContaining({ id: 'museum', kind: 'removed', reason: expect.any(String) }),
      )
      expect(result.difference.rates.removed).toBe(0)
    }
    if (event.kind === 'rain')
      expect(
        result.plan.evaluation.rows.find(({ id }) => id === 'museum')?.starts,
      ).toBeGreaterThanOrEqual(690)
    if (event.kind === 'traffic')
      expect(
        result.plan.evaluation.rows.find(({ id }) => id === 'museum')?.transit,
      ).toMatchObject({ source: 'override', minutes: 40 })
    if (event.kind === 'delay') expect(result.anchor).toBe(650)
    if (event.kind === 'early-finish') expect(result.anchor).toBe(580)
    expect(saved.items).toEqual([completed, active, future, fixed])
  })

  it('變動成本實際參與搜尋，偏好相同時保留原先的低票景點', () => {
    const b = { ...stop('b', 600), minutes: 40 }
    const a = { ...stop('a', 600), minutes: 40 }
    const original = { ...saved, start: 590, end: 640, items: [b] }
    const candidates = [a, b].map((item) => ({
      item: { ...item, start: null },
      votes: 1,
      required: false,
    }))
    const result = rescuePlan(
      original,
      candidates,
      [
        { placeId: 'a', voterId: '甲' },
        { placeId: 'b', voterId: '乙' },
      ],
      { kind: 'delay', availableAt: 600 },
      { ...date, now: 590, location },
    )
    expect(result.plan.draft.items.map(({ id }) => id)).toEqual(['b'])
    expect(result.difference.cost).toBe(0)
  })

  it('未來固定活動被事件排除或已無足夠時間時保留衝突診斷', () => {
    const result = rescuePlan(saved, [candidate], [], { kind: 'delay', availableAt: 740 }, common)
    expect(result.plan.draft.items).toContainEqual(fixed)
    expect(result.canApply).toBe(false)
    expect(result.message).toBe('尚未找到符合限制的可行安排。')
    expect(() =>
      rescuePlan(saved, [candidate], [], { kind: 'cancel', itemIds: ['reserved'] }, common),
    ).toThrow('固定或已開始')
    expect(evaluateDay(saved).canSave).toBe(true)
  })

  it('交通增加必須是有效且增加的有向路段，移日後仍採用新覆寫', () => {
    const moved = { ...future, routeRevision: 2 }
    const input = { ...saved, items: [completed, active, moved, fixed] }
    const choice = { ...candidate, item: { ...moved, start: null } }
    const result = rescuePlan(
      input,
      [choice],
      [],
      { kind: 'traffic', overrides: [{ from: 'origin', to: moved.id, minutes: 40 }] },
      common,
    )
    expect(result.plan.evaluation.rows.find(({ id }) => id === moved.id)?.transit).toMatchObject({
      source: 'override',
      minutes: 40,
    })
    expect(() =>
      rescuePlan(
        saved,
        [candidate],
        [],
        { kind: 'traffic', overrides: [{ from: 'origin', to: 'unknown', minutes: 40 }] },
        common,
      ),
    ).toThrow('路段')
    expect(() =>
      rescuePlan(
        saved,
        [candidate],
        [],
        { kind: 'traffic', overrides: [{ from: 'origin', to: future.id, minutes: 0 }] },
        common,
      ),
    ).toThrow('增加')
  })

  it('活動開始當下已受保護，提前結束採實際時間作錨點', () => {
    expect(() =>
      rescuePlan(
        saved,
        [candidate],
        [],
        { kind: 'cancel', itemIds: [active.id] },
        { ...common, now: 570, activeItemId: active.id },
      ),
    ).toThrow('固定或已開始')
    const result = rescuePlan(
      saved,
      [candidate],
      [],
      { kind: 'early-finish', finishedAt: 575 },
      common,
    )
    expect(result.anchor).toBe(575)
    expect(result.prefix).toEqual([completed, active])
  })
})
