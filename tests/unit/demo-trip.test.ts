import { expect, it } from 'vitest'
import {
  createDemoTrip,
  updateDemoVote,
  demoScheduleInput,
  demoDates,
} from '../../src/demo/demo-trip'
import { compareFairSchedules } from '../../src/scheduling/compare-schedules'
import { summarizeExpenses } from '../../src/finance/settlement'
import { decodeDemoTrip } from '../../src/demo/demo-validation'
import { rescuePlan } from '../../src/scheduling/rescue-plan'
import type { RescueEvent } from '../../src/scheduling/rescue-plan'
import { composeRescueDay } from '../../src/scheduling/rescue-day'

it('一鍵建立五位旅伴、三日四十候選及完整虛構帳本，沿用真實排程與整數分帳', () => {
  const original = createDemoTrip()
  const other = createDemoTrip()
  expect(original.kind).toBe('fictional-demo')
  expect(original.members).toHaveLength(5)
  expect(Object.keys(original.days)).toHaveLength(3)
  expect(new Date(demoDates[0] * 86400000).toISOString().slice(0, 10)).toBe('2026-12-04')
  expect(original.places).toHaveLength(40)
  expect(original.expenses.length).toBeGreaterThanOrEqual(15)
  expect(original.budgetMinor).toBe(2500000)
  expect(
    original.places.every((place) => place.sourceUrl.startsWith('https://www.twtainan.net/')),
  ).toBe(true)
  const summary = summarizeExpenses(
    original.expenses,
    'TWD',
    original.budgetMinor,
    original.repayments,
  )
  expect(summary.total).toBe(2110000n)
  expect(summary.remaining).toBe(390000n)
  expect(summary.members.find((m) => m.uid === 'demo-e')?.balance).toBe(0n)
  expect(new Set(Object.values(original.personalBudgets)).size).toBe(5)
  const placeId = original.places[0].id
  const changed = updateDemoVote(original, 'demo-c', placeId, true)
  expect(changed.revision).toBe(2)
  expect(other.revision).toBe(1)
  const input = demoScheduleInput(original, 0)
  const plans = compareFairSchedules(input.base, input.candidates.slice(0, 20), original.votes, {
    viewerId: 'demo-c',
    date: input.date,
  })
  expect(plans.plans.length).toBe(3)
  for (const { plan } of plans.plans) {
    expect(plan.canApply).toBe(true)
    expect(plan.evaluation.rows.find(({ id }) => id === 'demo-lunch')).toMatchObject({
      starts: 720,
      ends: 780,
    })
    expect(plan.preferences.minimum).not.toBeNull()
  }
})

it('第二天六事件使用同一救援器，保留午餐與可保存的前綴；還款確認僅改淨額', () => {
  const trip = createDemoTrip(),
    input = demoScheduleInput(trip, 1)
  const tree = input.original.items.find((i) => i.placeId === 'demo-place-806')!,
    island = input.original.items.find((i) => i.placeId === 'demo-place-5520')!
  const context = { ...input.date, now: 580, location: tree.location, activeItemId: tree.id }
  const events: RescueEvent[] = [
    { kind: 'delay', availableAt: 620 },
    { kind: 'early-finish', finishedAt: 580 },
    { kind: 'closure', itemIds: [island.id] },
    { kind: 'cancel', itemIds: [island.id] },
    { kind: 'rain', itemIds: [island.id], until: 900 },
    { kind: 'traffic', overrides: [{ from: 'origin', to: island.id, minutes: 60 }] },
  ]
  for (const event of events) {
    const result = rescuePlan(
      input.original,
      input.candidates.slice(0, 20),
      trip.votes,
      event,
      context,
    )
    expect(result.canApply).toBe(true)
    const days: typeof trip.days = [...trip.days]
    days[1] = composeRescueDay(input.original, result)
    expect(
      decodeDemoTrip({ ...trip, days }).days[1].items.some(
        (i) => i.id === 'demo-lunch-1' && i.start === 720,
      ),
    ).toBe(true)
  }
  const before = summarizeExpenses(trip.expenses, 'TWD', trip.budgetMinor, trip.repayments)
  const after = summarizeExpenses(
    trip.expenses,
    'TWD',
    trip.budgetMinor,
    trip.repayments.map((p) => (p.id === 'demo-pending' ? { ...p, status: 'confirmed' } : p)),
  )
  expect(after.total).toBe(before.total)
  expect(
    after.members.find((m) => m.uid === 'demo-d')!.balance -
      before.members.find((m) => m.uid === 'demo-d')!.balance,
  ).toBe(30000n)
})

it('本機重讀拒絕私人模式、外部角色、重複票、假來源、不完整日程及非整數帳款，不把損壞資料當新示範', () => {
  const original = createDemoTrip()
  expect(decodeDemoTrip(structuredClone(original))).toEqual(original)
  const changes = [
    (trip: typeof original) => {
      Object.assign(trip, { kind: 'private' })
    },
    (trip: typeof original) => {
      trip.members[0].uid = 'real-account'
    },
    (trip: typeof original) => {
      trip.votes.push(trip.votes[0])
    },
    (trip: typeof original) => {
      trip.places[0].sourceUrl = 'javascript:alert(1)'
    },
    (trip: typeof original) => {
      trip.days[0].items[0].location = { lat: 200, lng: 120 }
    },
    (trip: typeof original) => {
      trip.expenses[0].amountMinor = 1.2
    },
  ]
  for (const change of changes) {
    const broken = structuredClone(original)
    change(broken)
    expect(() => decodeDemoTrip(broken)).toThrow('示範資料')
  }
})
