import { useMemo } from 'react'
import { RescueWorkspace } from '../scheduling/RescueWorkspace'
import type { RescueRepository } from '../scheduling/RescueWorkspace'
import type { RainPreview } from '../scheduling/google-travel-preview'
import { applyGuestRescue, previewGuestRescue, readGuestRescueInputs } from './guest-store'
import type { GuestTrip } from './guest-trip'

export interface GuestRescueStore {
  read: (localId: string, day: number) => Promise<ReturnType<typeof readGuestRescueInputs>>
  preview: (...args: Parameters<typeof previewGuestRescue>) => Promise<ReturnType<typeof previewGuestRescue>>
  apply: (...args: Parameters<typeof applyGuestRescue>) => Promise<GuestTrip>
}

export function GuestRescuePanel({
  trip,
  day,
  dismiss,
  applied,
  refreshed,
  rain,
  createStore,
}: {
  trip: GuestTrip
  day: number
  dismiss: () => void
  applied: (trip: GuestTrip) => void
  refreshed: (trip: GuestTrip) => void
  rain?: RainPreview
  createStore?: () => GuestRescueStore
}) {
  const localId = trip.localId
  const repository = useMemo<RescueRepository>(() => {
    let revision: number | null = null
    const store = createStore?.()
    return {
      read: async () => {
        const input = store ? await store.read(localId, day) : readGuestRescueInputs(localId, day)
        revision = input.scheduleRevision
        refreshed(input.trip)
        return input
      },
      preview: async (event, context, selected) => {
        if (revision === null) throw new Error('請先讀取本機救援輸入。')
        return store
          ? store.preview(localId, revision, event, context, selected)
          : previewGuestRescue(localId, revision, event, context, selected)
      },
      apply: async (id) => {
        applied(store ? await store.apply(localId, day, id) : applyGuestRescue(localId, day, id))
      },
    }
  }, [localId, day, applied, refreshed, createStore])
  return (
    <RescueWorkspace
      repository={repository}
      day={day}
      timeZone={trip.settings.timeZone}
      inputRevision={trip.revision}
      latestRevision={trip.days.find((entry) => entry.day === day)!.revision}
      connected
      simulation={Boolean(createStore)}
      initialRain={rain}
      scope="本機"
      dismiss={dismiss}
      applied={dismiss}
    />
  )
}
