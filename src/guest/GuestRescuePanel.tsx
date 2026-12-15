import { useMemo } from 'react'
import { RescueWorkspace } from '../scheduling/RescueWorkspace'
import type { RescueRepository } from '../scheduling/RescueWorkspace'
import type { RainPreview } from '../scheduling/google-travel-preview'
import { applyGuestRescue, previewGuestRescue, readGuestRescueInputs } from './guest-store'
import type { GuestTrip } from './guest-trip'

export function GuestRescuePanel({
  trip,
  day,
  dismiss,
  applied,
  refreshed,
  rain,
}: {
  trip: GuestTrip
  day: number
  dismiss: () => void
  applied: (trip: GuestTrip) => void
  refreshed: (trip: GuestTrip) => void
  rain?: RainPreview
}) {
  const localId = trip.localId
  const repository = useMemo<RescueRepository>(() => {
    let revision: number | null = null
    return {
      read: async () => {
        const input = readGuestRescueInputs(localId, day)
        revision = input.scheduleRevision
        refreshed(input.trip)
        return input
      },
      preview: async (event, context, selected) => {
        if (revision === null) throw new Error('請先讀取本機救援輸入。')
        return previewGuestRescue(localId, revision, event, context, selected)
      },
      apply: async (id) => {
        applied(applyGuestRescue(localId, day, id))
      },
    }
  }, [localId, day, applied, refreshed])
  return (
    <RescueWorkspace
      repository={repository}
      day={day}
      timeZone={trip.settings.timeZone}
      inputRevision={trip.revision}
      latestRevision={trip.days.find((entry) => entry.day === day)!.revision}
      connected
      initialRain={rain}
      scope="本機"
      dismiss={dismiss}
      applied={dismiss}
    />
  )
}
