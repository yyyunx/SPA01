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
import { evaluateDay } from '../../src/scheduling/manual-day'
import { placeMapSearch } from '../../src/places/place-links'

it('一鍵建立五位旅伴、三日四十候選及完整虛構帳本，沿用真實排程與整數分帳', () => {
  const original = createDemoTrip()
  const other = createDemoTrip()
  expect(original.kind).toBe('fictional-demo')
  expect(original.schema).toBe(3)
  expect(original.members).toHaveLength(5)
  expect(Object.keys(original.days)).toHaveLength(3)
  expect(new Date(demoDates[0] * 86400000).toISOString().slice(0, 10)).toBe('2026-12-04')
  expect(original.places).toHaveLength(40)
  expect(original.expenses.length).toBeGreaterThanOrEqual(15)
  expect(original.votes).toHaveLength(55)
  expect(original.budgetMinor).toBe(1250000)
  for (const place of original.places) {
    expect(place.address).toMatch(/^高雄市/u)
    expect(place.sourceUrl).toMatch(
      /^https:\/\/(?:khh\.travel|data\.gov\.tw|oga\.nsysu\.edu\.tw|www\.openstreetmap\.org)\//u,
    )
    expect(place.location!.lat).toBeGreaterThan(22.58)
    expect(place.location!.lat).toBeLessThan(22.69)
    expect(place.location!.lng).toBeGreaterThan(120.25)
    expect(place.location!.lng).toBeLessThan(120.31)
    expect(placeMapSearch(place, '高雄').kind).toBe('address')
  }
  expect(original.places.find(({ id }) => id === 'demo-khh-195')?.hours.wed).toEqual([])
  expect(original.places.find(({ id }) => id === 'demo-khh-campus')?.hours.sat).toBeNull()
  expect(original.days.every((day) => evaluateDay(day).canSave)).toBe(true)
  const summary = summarizeExpenses(
    original.expenses,
    'TWD',
    original.budgetMinor,
    original.repayments,
  )
  expect(summary.total).toBe(1107000n)
  expect(summary.remaining).toBe(143000n)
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
  expect(
    new Set(plans.plans.map(({ plan }) => plan.draft.items.map(({ id }) => id).join(','))).size,
  ).toBe(3)
  const balanced = plans.plans.find(({ preset }) => preset === 'balanced')!.plan
  const lessTravel = plans.plans.find(({ preset }) => preset === 'lessTravel')!.plan
  const moreStops = plans.plans.find(({ preset }) => preset === 'moreStops')!.plan
  expect(balanced.preferences.minimum).toBeGreaterThan(lessTravel.preferences.minimum!)
  expect(lessTravel.evaluation.totalTravel).toBeLessThan(balanced.evaluation.totalTravel)
  expect(moreStops.preferences.selected).toBeGreaterThanOrEqual(lessTravel.preferences.selected)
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
  const campus = input.original.items.find((i) => i.placeId === 'demo-khh-campus')!,
    westBay = input.original.items.find((i) => i.placeId === 'demo-khh-165')!,
    consulate = input.original.items.find((i) => i.placeId === 'demo-khh-195')!
  const consulateRow = evaluateDay(input.original).rows.find(({ id }) => id === consulate.id)!
  const context = { ...input.date, now: 600, location: campus.location }
  const events: RescueEvent[] = [
    { kind: 'delay', availableAt: 620 },
    { kind: 'early-finish', finishedAt: consulateRow.starts + 15 },
    { kind: 'closure', itemIds: [consulate.id] },
    { kind: 'cancel', itemIds: [westBay.id] },
    { kind: 'rain', itemIds: [westBay.id], until: input.original.end },
    { kind: 'traffic', overrides: [{ from: 'origin', to: westBay.id, minutes: 60 }] },
  ]
  for (const event of events) {
    const result = rescuePlan(
      input.original,
      input.candidates.slice(0, 20),
      trip.votes,
      event,
      event.kind === 'early-finish'
        ? {
            ...context,
            now: event.finishedAt,
            location: consulate.location,
            activeItemId: consulate.id,
          }
        : context,
    )
    expect(result.canApply).toBe(true)
    const days: typeof trip.days = [...trip.days]
    days[1] = composeRescueDay(input.original, result)
    expect(days[1].items[0]).toEqual(campus)
    if (event.kind === 'rain') {
      expect(days[1].items.some(({ id }) => id === westBay.id)).toBe(false)
      expect(result.difference.changes.some(({ kind }) => kind === 'added')).toBe(true)
      expect(
        days[1].items.some(({ placeId }) =>
          trip.places.some(({ id, setting }) => id === placeId && setting === 'indoor'),
        ),
      ).toBe(true)
    }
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
  ).toBe(15000n)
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
