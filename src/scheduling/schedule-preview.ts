import type { greedyWithLocalSearch } from './local-search'
import type { PreferenceMetrics } from './schedule-preferences'
import type { SchedulePreset } from './compare-schedules'
import type { DayDraft } from './manual-day'
import type { ScheduleCandidate, ScheduleDate } from './greedy-schedule'
import type { PlaceValues } from '../places/place'

export interface SchedulePreview {
  result: ReturnType<typeof greedyWithLocalSearch>
  preferences?: PreferenceMetrics
}
export interface PreviewOption<T extends SchedulePreview = SchedulePreview> {
  preset: SchedulePreset
  proposal: T
}
export interface LocalScheduleInput {
  original: DayDraft
  base: DayDraft
  candidates: ScheduleCandidate[]
  date: ScheduleDate
}
export type LocalSchedulePlace = PlaceValues & { id: string; mustVisit: boolean }
