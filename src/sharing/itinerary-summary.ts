import type { SavedDay } from '../scheduling/day-store'
import { evaluateDay } from '../scheduling/manual-day'
import { itineraryFitsTimeZone } from '../scheduling/itinerary-timezone'
import type { TripValues } from '../trips/trip-calendar'
import { tripDates } from '../trips/trip-calendar'

type SummaryTrip = Pick<TripValues, 'name' | 'destination' | 'timeZone' | 'startDay' | 'endDay'>

export function selectedShareDates(trip: SummaryTrip, selected: number[]): number[] {
  if (
    !selected.length ||
    selected.length > 7 ||
    new Set(selected).size !== selected.length ||
    selected.some((day) => !Number.isInteger(day) || day < trip.startDay || day > trip.endDay)
  )
    throw new Error('請選取旅程範圍內已儲存的日期，且不可重複。')
  return [...selected].sort((a, b) => a - b)
}

export function createItinerarySummary(trip: SummaryTrip, days: SavedDay[], selected: number[]) {
  const selection = selectedShareDates(trip, selected)
  if (selection.some((day) => !days.some((record) => record.day === day)))
    throw new Error('請選取旅程範圍內已儲存的日期，且不可重複。')
  const dates = tripDates(trip.startDay, trip.endDay)
  const selectedDays = selection.map((day) => days.find((record) => record.day === day)!)
  if (
    selectedDays.some(
      (record) =>
        record.timeZone !== trip.timeZone ||
        !itineraryFitsTimeZone(record.day, record.draft, trip.timeZone),
    )
  )
    throw new Error('已儲存行程需要重新核對時間或時區。')
  return {
    title: trip.name,
    destination: trip.destination,
    timeZone: trip.timeZone,
    days: selectedDays.map((record) => {
      const evaluation = evaluateDay(record.draft)
      return {
        date: dates[record.day - trip.startDay].iso,
        mode: record.draft.mode,
        items: evaluation.rows.map((row) => ({
          name: row.name,
          starts: row.starts,
          ends: row.ends,
          fixed: row.kind === 'fixed',
          completed: row.completed === true,
          travelMinutes: row.travelMinutes,
          travelSource: row.transit.source,
          hoursUnknown: row.kind === 'visit' && row.opening === null,
        })),
        ...(record.draft.destination
          ? {
              destination: {
                name: record.draft.destination.name,
                arrives: evaluation.finish,
                travelMinutes: evaluation.finalLeg.minutes ?? 0,
                travelSource: evaluation.finalLeg.source,
              },
            }
          : {}),
      }
    }),
  }
}

export type ItinerarySummary = ReturnType<typeof createItinerarySummary>

export function itinerarySummaryText(summary: ItinerarySummary): string {
  const clock = (minute: number) =>
    `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`
  const lines = [
    `TripSync｜${summary.title}`,
    `目的地：${summary.destination}`,
    `時間以 ${summary.timeZone} 為準`,
  ]
  for (const day of summary.days) {
    lines.push('', `${day.date}｜${day.mode === 'walking' ? '步行' : '車行'}`)
    if (!day.items.length) lines.push('當日尚無活動。')
    for (const item of day.items) {
      if (item.travelSource !== 'omitted')
        lines.push(
          item.travelSource === 'missing'
            ? '交通資料待確認'
            : `交通：${item.travelSource === 'override' ? '手動' : '估算'} ${item.travelMinutes} 分鐘`,
        )
      const tags = [item.fixed ? '固定活動' : '', item.completed ? '已完成' : ''].filter(Boolean)
      lines.push(
        `${clock(item.starts)}–${clock(item.ends)} ${item.name}${tags.length ? `（${tags.join(' · ')}）` : ''}`,
      )
      if (item.hoursUnknown) lines.push('提醒：營業時間待確認')
    }
    if (day.destination) {
      const target = day.destination
      if (target.travelSource !== 'omitted')
        lines.push(
          `交通：${target.travelSource === 'override' ? '手動' : '估算'} ${target.travelMinutes} 分鐘`,
        )
      lines.push(`${clock(target.arrives)} 抵達 ${target.name}`)
    }
  }
  return [...lines, '', '此為已儲存行程副本，後續變更不會同步。'].join('\n')
}
