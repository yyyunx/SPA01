import { createExpenseRecord } from '../finance/expense'
import { readLocalDay, isLocalInteger as integer, isLocalText as text } from '../scheduling/local-day-format'
import { createDemoTrip, demoDates, demoPlaceCatalog } from './demo-trip'
import type { DemoTrip } from './demo-trip'
import { summarizeExpenses } from '../finance/settlement'
import { placeCategories, weekdayKeys } from '../places/place'
import { draftPlace, placeValues } from '../places/place-draft'

const location = (value: unknown) =>
  value === null ||
  (typeof value === 'object' &&
    value !== null &&
    'lat' in value &&
    'lng' in value &&
    typeof value.lat === 'number' &&
    typeof value.lng === 'number' &&
    Number.isFinite(value.lat) &&
    Number.isFinite(value.lng) &&
    Math.abs(value.lat) <= 90 &&
    Math.abs(value.lng) <= 180)

export function decodeDemoTrip(value: unknown): DemoTrip {
  try {
    if (!value || typeof value !== 'object') throw new Error()
    const trip = value as DemoTrip
    const initial = createDemoTrip()
    if (
      trip.schema !== 3 ||
      trip.kind !== 'fictional-demo' ||
      typeof trip.instanceId !== 'string' ||
      !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/u.test(trip.instanceId) ||
      !integer(trip.revision, 1) ||
      JSON.stringify(trip.members) !== JSON.stringify(initial.members) ||
      !Array.isArray(trip.places) ||
      trip.places.length > 60 ||
      !Array.isArray(trip.votes) ||
      !Array.isArray(trip.days) ||
      trip.days.length !== 3 ||
      !Array.isArray(trip.expenses) ||
      !integer(trip.budgetMinor, 0)
    )
      throw new Error()
    const catalog = new Map(demoPlaceCatalog().map((place) => [place.id, place]))
    const places = new Set<string>()
    for (const place of trip.places) {
      if (!place || typeof place.id !== 'string') throw new Error()
      const source = catalog.get(place.id)
      const validMetadata = source
        ? place.demoDay === source.demoDay && place.setting === source.setting
        : /^demo-custom-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u.test(place.id) &&
          place.demoDay === null && place.setting === 'mixed' && place.mustVisit === false
      if (
        !validMetadata ||
        places.has(place.id) ||
        !text(place.name) ||
        !Object.hasOwn(placeCategories, place.category) ||
        !location(place.location) ||
        !integer(place.stayMinutes, 1, 1440) ||
        typeof place.mustVisit !== 'boolean' ||
        typeof place.sourceUrl !== 'string' ||
        typeof place.notes !== 'string' ||
        !place.hours ||
        weekdayKeys.some((day) => !Object.hasOwn(place.hours, day))
      )
        throw new Error()
      placeValues(draftPlace(place))
      places.add(place.id)
    }
    const members = new Set(initial.members.map(({ uid }) => uid))
    const votes = new Set<string>()
    for (const vote of trip.votes) {
      const key = JSON.stringify([vote.voterId, vote.placeId])
      if (!members.has(vote.voterId) || !places.has(vote.placeId) || votes.has(key))
        throw new Error()
      votes.add(key)
    }
    const itemIds = new Set<string>()
    for (const [index, raw] of trip.days.entries()) {
      const day = readLocalDay(raw, demoDates[index], 'Asia/Taipei')
      for (const item of day.items) {
        if (
          itemIds.has(item.id) ||
          (item.placeId !== null && !places.has(item.placeId)) ||
          (item.kind === 'visit' && item.placeId === null)
        )
          throw new Error()
        itemIds.add(item.id)
      }
      if (day.resume)
        for (const anchor of [day.resume, ...(day.resume.previous ?? [])])
          if (!integer(anchor.at, day.start, day.end)) throw new Error()
    }
    const expenseIds = new Set<string>()
    for (const expense of trip.expenses) {
      if (
        !expense ||
        !text(expense.id, 128) ||
        expenseIds.has(expense.id) ||
        expense.currency !== 'TWD'
      )
        throw new Error()
      const checked = createExpenseRecord(expense, initial.members, 'TWD')
      if (
        JSON.stringify(checked.memberNames) !== JSON.stringify(expense.memberNames) ||
        JSON.stringify(checked.participantIds) !== JSON.stringify(expense.participantIds)
      )
        throw new Error()
      expenseIds.add(expense.id)
    }
    if (
      !trip.personalBudgets ||
      Object.keys(trip.personalBudgets).length !== members.size ||
      [...members].some((uid) => !integer(trip.personalBudgets[uid], 0)) ||
      !Array.isArray(trip.repayments)
    )
      throw new Error()
    for (const payment of trip.repayments)
      if (
        !members.has(payment.fromId) ||
        !members.has(payment.toId) ||
        Object.entries(payment.memberNames).some(
          ([uid, name]) => initial.members.find((m) => m.uid === uid)?.displayName !== name,
        )
      )
        throw new Error()
    summarizeExpenses(trip.expenses, 'TWD', trip.budgetMinor, trip.repayments)
    return structuredClone(trip)
  } catch {
    throw new Error('本機示範資料格式無法辨識，尚未覆寫；請重新讀取或確認重設。')
  }
}
