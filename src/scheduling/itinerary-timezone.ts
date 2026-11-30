import { evaluateDay } from './manual-day'
import type { DayDraft, DayEvaluation } from './manual-day'
import { resumePoints } from './rescue-anchors'

const dayMillis = 86400000
const minuteMillis = 60000

function localClock(timeZone: string) {
  const formatter = new Intl.DateTimeFormat('en', {
    timeZone,
    calendar: 'iso8601',
    numberingSystem: 'latn',
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  })
  return (instant: number) => {
    const parts = Object.fromEntries(
      formatter.formatToParts(instant).map(({ type, value }) => [type, Number(value)]),
    )
    const wall = new Date(0)
    wall.setUTCFullYear(parts.year, parts.month - 1, parts.day)
    wall.setUTCHours(parts.hour, parts.minute, parts.second, 0)
    return wall.getTime()
  }
}

function calendarResolver(day: number, timeZone: string) {
  const epoch = day * dayMillis
  const wallAt = localClock(timeZone)
  const offsets = new Set(
    [-2, -1, 0, 1, 2].map((shift) => {
      const instant = epoch + shift * dayMillis
      return wallAt(instant) - instant
    }),
  )
  return (minute: number): number | null => {
    const target = epoch + minute * minuteMillis
    const candidates = [...offsets]
      .map((offset) => target - offset)
      .filter((instant) => wallAt(instant) === target)
    return candidates.length === 1 ? candidates[0] : null
  }
}

export function calendarInstant(day: number, minute: number, timeZone: string) {
  return calendarResolver(day, timeZone)(minute)
}

export function itineraryFitsTimeZone(day: number, draft: DayDraft, timeZone: string) {
  return createItineraryTimeZoneCheck(day, timeZone)(draft, evaluateDay(draft))
}

export function createItineraryTimeZoneCheck(day: number, timeZone: string) {
  const resolve = calendarResolver(day, timeZone)
  const resolved = new Map<number, number | null>()
  function at(minute: number) {
    if (!resolved.has(minute)) resolved.set(minute, resolve(minute))
    return resolved.get(minute) ?? null
  }
  const fits = (start: number, end: number) => {
    const from = at(start)
    const to = at(end)
    return from !== null && to !== null && to - from === (end - start) * minuteMillis
  }
  return (draft: DayDraft, evaluation: DayEvaluation) => {
    if (!evaluation.canSave || at(draft.start) === null || at(draft.end) === null) return false
    let lastEnd = draft.start
    let previousId: string | null = null
    const anchors = new Map(resumePoints(draft).map((point) => [point.afterId, point.at]))
    for (const row of evaluation.rows) {
      if (anchors.has(previousId)) lastEnd = anchors.get(previousId)!
      if (!fits(lastEnd, row.arrives) || !fits(row.starts, row.ends)) return false
      lastEnd = row.ends
      previousId = row.itemId
    }
    if (anchors.has(previousId)) lastEnd = anchors.get(previousId)!
    return !draft.destination || fits(lastEnd, evaluation.finish)
  }
}
