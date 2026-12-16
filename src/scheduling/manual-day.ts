import { distanceMeters } from '../places/place'
import type { OpeningDay, PlaceLocation } from '../places/place'
import { resumePoints } from './rescue-anchors'

export type TravelMode = 'walking' | 'driving'

export interface ItineraryPoint {
  name: string
  location: PlaceLocation | null
  routeRevision?: number
}

export interface DayItem extends ItineraryPoint {
  id: string
  placeId: string | null
  kind: 'visit' | 'fixed'
  completed?: boolean
  minutes: number
  start: number | null
  opening: OpeningDay
  notBefore?: number
}

export interface TravelOverride {
  from: string
  to: string
  minutes: number
  fromRouteRevision?: number
  toRouteRevision?: number
}

export interface ResumeAnchor {
  afterId: string | null
  at: number
  point: ItineraryPoint
}

export interface DayDraft {
  resume?: ResumeAnchor & { previous?: ResumeAnchor[] }
  start: number
  end: number
  mode: TravelMode
  origin: ItineraryPoint | null
  destination: ItineraryPoint | null
  items: DayItem[]
  overrides: TravelOverride[]
}

const travelDefaults = {
  walking: { kilometersPerHour: 4, buffer: 5 },
  driving: { kilometersPerHour: 25, buffer: 10 },
} as const

export const originId = 'origin'
export const destinationId = 'destination'
const minutesInDay = 1440

export type TravelLeg = {
  minutes: number | null
  meters: number | null
  source: 'estimate' | 'override' | 'missing' | 'omitted' | 'google'
}

export type DayTravel = (
  from: ItineraryPoint | null,
  to: ItineraryPoint | null,
  fromId: string,
  toId: string,
) => TravelLeg

export function resolveTravel(
  from: ItineraryPoint | null,
  to: ItineraryPoint | null,
  mode: TravelMode,
  overrides: readonly TravelOverride[],
  fromId: string,
  toId: string,
): TravelLeg {
  if (!from || !to) return { minutes: 0, meters: null, source: 'omitted' }
  const meters = from.location && to.location ? distanceMeters(from.location, to.location) : null
  const override = overrides.find(
    (leg) =>
      leg.from === fromId &&
      leg.to === toId &&
      (leg.fromRouteRevision ?? 0) === (from.routeRevision ?? 0) &&
      (leg.toRouteRevision ?? 0) === (to.routeRevision ?? 0),
  )
  if (override) return { minutes: override.minutes, meters, source: 'override' }
  if (meters === null) return { minutes: null, meters, source: 'missing' }
  const { kilometersPerHour, buffer } = travelDefaults[mode]
  const minutes = meters > 0 ? Math.ceil((meters / 1000 / kilometersPerHour) * 60 + buffer) : 0
  return { minutes, meters, source: 'estimate' }
}

export type ScheduleIssueCode =
  | 'invalid-day'
  | 'invalid-item'
  | 'invalid-override'
  | 'overlap'
  | 'travel-short'
  | 'travel-missing'
  | 'closed'
  | 'hours-unknown'
  | 'day-overflow'
  | 'time-zone'

export type ScheduleIssue = {
  code: ScheduleIssueCode
  hard: boolean
  itemId?: string
  from?: string
}

export interface ScheduleRow extends DayItem {
  itemId: string
  arrives: number
  starts: number
  ends: number
  travelMinutes: number
  waitMinutes: number
  transit: TravelLeg
}

export interface DayEvaluation {
  rows: ScheduleRow[]
  issues: ScheduleIssue[]
  totalTravel: number
  totalWait: number
  finish: number
  finalLeg: TravelLeg
  canSave: boolean
}

function isMinute(value: number) {
  return Number.isInteger(value) && value >= 0 && value <= minutesInDay
}

function openingStart(item: DayItem, earliest: number) {
  const restriction = item.notBefore ?? 0
  if (item.start !== null && item.start < restriction) return null
  if (!item.opening) return Math.max(earliest, restriction)
  for (const [from, to] of item.opening) {
    const start = item.start ?? Math.max(earliest, from, restriction)
    if (start >= from && start + item.minutes <= to) return start
  }
  return null
}

export function createDayEvaluator(
  draft: DayDraft,
  travel: DayTravel = (from, to, fromId, toId) =>
    resolveTravel(from, to, draft.mode, draft.overrides, fromId, toId),
) {
  const issues: ScheduleIssue[] = []
  const overrideKeys = new Set<string>()

  if (!isMinute(draft.start) || !isMinute(draft.end) || draft.start >= draft.end) {
    issues.push({ code: 'invalid-day', hard: true })
  }
  for (const leg of draft.overrides) {
    const key = JSON.stringify([leg.from, leg.to])
    if (!isMinute(leg.minutes) || leg.from === leg.to || overrideKeys.has(key)) {
      issues.push({ code: 'invalid-override', hard: true, from: leg.from, itemId: leg.to })
    }
    overrideKeys.add(key)
  }
  return (items: DayItem[]) => evaluateItems(draft, travel, items, [...issues])
}

export function evaluateDay(draft: DayDraft, travel?: DayTravel) {
  return createDayEvaluator(draft, travel)(draft.items)
}

function evaluateItems(
  draft: DayDraft,
  travel: DayTravel,
  items: DayItem[],
  issues: ScheduleIssue[],
): DayEvaluation {
  const rows: ScheduleRow[] = []
  const seenItems = new Set<string>([originId, destinationId])
  let totalTravel = 0
  let totalWait = 0
  let previousEnd = draft.start
  let previousId = originId
  let overlapFrom = originId
  let previousPoint = draft.origin
  const anchors = new Map(resumePoints(draft).map((point) => [point.afterId ?? originId, point]))
  const resumed = new Set<string>()

  function resumeIfNeeded() {
    const anchor = anchors.get(previousId)
    if (!anchor || resumed.has(previousId)) return
    resumed.add(previousId)
    previousEnd = anchor.at
    previousPoint = anchor.point
    previousId = originId
    overlapFrom = originId
  }

  for (const item of items) {
    resumeIfNeeded()
    if (
      !item.id ||
      seenItems.has(item.id) ||
      !item.name.trim() ||
      !isMinute(item.minutes) ||
      item.minutes === 0 ||
      (item.start === null ? item.kind === 'fixed' || item.completed : !isMinute(item.start))
    ) {
      issues.push({ code: 'invalid-item', itemId: item.id, hard: true })
      continue
    }
    seenItems.add(item.id)
    const transit = travel(previousPoint, item, previousId, item.id)
    if (transit.minutes === null)
      issues.push({ code: 'travel-missing', itemId: item.id, from: previousId, hard: true })
    const travelMinutes = transit.minutes ?? 0
    const arrives = previousEnd + travelMinutes
    let availableStart = arrives
    if (item.kind === 'visit') {
      const opening = openingStart(item, arrives)
      if (opening === null) issues.push({ code: 'closed', itemId: item.id, hard: true })
      else availableStart = opening
      if (item.opening === null)
        issues.push({ code: 'hours-unknown', itemId: item.id, hard: false })
    }
    const starts = item.start ?? availableStart
    if (starts < previousEnd) {
      issues.push({ code: 'overlap', itemId: item.id, from: overlapFrom, hard: true })
    } else if (starts < arrives) {
      issues.push({ code: 'travel-short', itemId: item.id, from: previousId, hard: true })
    }
    const ends = starts + item.minutes
    if (ends > draft.end) issues.push({ code: 'day-overflow', itemId: item.id, hard: true })
    const waitMinutes = previousPoint ? Math.max(0, starts - arrives) : 0
    rows.push({
      ...item,
      itemId: item.id,
      arrives,
      starts,
      ends,
      travelMinutes,
      waitMinutes,
      transit,
    })
    totalWait += waitMinutes
    totalTravel += travelMinutes
    if (ends >= previousEnd) {
      previousEnd = ends
      overlapFrom = item.id
    }
    previousPoint = item
    previousId = item.id
  }

  resumeIfNeeded()
  if (
    resumed.size !== anchors.size ||
    resumePoints(draft).some(
      (point) => !isMinute(point.at) || point.at < draft.start || point.at > draft.end,
    )
  )
    issues.push({ code: 'invalid-day', hard: true })
  const finalLeg = travel(previousPoint, draft.destination, previousId, destinationId)
  if (finalLeg.minutes === null)
    issues.push({ code: 'travel-missing', itemId: destinationId, from: previousId, hard: true })
  const finish = previousEnd + (finalLeg.minutes ?? 0)
  if (draft.destination && finish > draft.end)
    issues.push({ code: 'day-overflow', itemId: destinationId, hard: true })
  totalTravel += finalLeg.minutes ?? 0
  return {
    rows,
    issues,
    totalTravel,
    totalWait,
    finish,
    finalLeg,
    canSave: !issues.some((issue) => issue.hard),
  }
}
