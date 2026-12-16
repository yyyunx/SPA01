import { useMemo } from 'react'
import { getTripFirestore } from '../lib/firestore'
import { readSmartScheduleInputs } from './smart-schedule-store'
import { applyRescue, persistRescuePreview } from './rescue-store'
import { RescueWorkspace } from './RescueWorkspace'
import type { RescueRepository } from './RescueWorkspace'

export function RescuePanel(props: {
  tripId: string
  viewerId: string
  day: number
  timeZone: string
  latestRevision: number
  connected: boolean
  dismiss: () => void
  applied: () => void
}) {
  const { tripId, viewerId, day, timeZone } = props
  const db = getTripFirestore()
  const repository = useMemo<RescueRepository>(
    () => ({
      read: () => readSmartScheduleInputs(db, tripId, day, timeZone),
      preview: (event, context, selected) =>
        persistRescuePreview(db, tripId, viewerId, event, context, selected),
      apply: (id) => applyRescue(db, tripId, viewerId, day, id),
    }),
    [db, tripId, viewerId, day, timeZone],
  )
  return <RescueWorkspace {...props} repository={repository} allowDeviceLocation />
}
