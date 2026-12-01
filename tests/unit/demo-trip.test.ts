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

it('一鍵建立獨立的三位虛構旅伴兩日樣本，共用真實排程與整數分帳能力', () => {
  const original = createDemoTrip()
  const other = createDemoTrip()
  expect(original.kind).toBe('fictional-demo')
  expect(original.members).toHaveLength(3)
  expect(Object.keys(original.days)).toHaveLength(2)
  expect(new Date(demoDates[0] * 86400000).toISOString().slice(0, 10)).toBe('2026-12-04')
  expect(original.places.length).toBeGreaterThanOrEqual(5)
  expect(
    original.places.every((place) => place.sourceUrl.startsWith('https://www.twtainan.net/')),
  ).toBe(true)
  const summary = summarizeExpenses(original.expenses, 'TWD', original.budgetMinor)
  expect(summary.total).toBe(270000n)
  expect(summary.remaining).toBe(330000n)
  const placeId = original.places[0].id
  const changed = updateDemoVote(original, 'demo-c', placeId, true)
  expect(changed.revision).toBe(2)
  expect(other.revision).toBe(1)
  const input = demoScheduleInput(changed, 0)
  const plans = compareFairSchedules(input.base, input.candidates, changed.votes, {
    viewerId: 'demo-c',
    date: input.date,
  })
  expect(plans.plans.length).toBeGreaterThan(0)
  for (const { plan } of plans.plans) {
    expect(plan.canApply).toBe(true)
    expect(plan.evaluation.rows.find(({ id }) => id === 'demo-lunch')).toMatchObject({
      starts: 720,
      ends: 780,
    })
    expect(plan.preferences.minimum).not.toBeNull()
  }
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
