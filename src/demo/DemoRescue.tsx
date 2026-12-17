import { useMemo, useRef } from 'react'
import { RescueWorkspace } from '../scheduling/RescueWorkspace'
import type { RescueRepository } from '../scheduling/RescueWorkspace'
import type { RainPreview } from '../scheduling/google-travel-preview'
import { rescuePlan } from '../scheduling/rescue-plan'
import { composeRescueDay } from '../scheduling/rescue-day'
import { openDemoTrip } from './demo-store'
import { demoDates, demoScheduleInput } from './demo-trip'
import type { DemoTrip } from './demo-trip'

const westBayRain = { now: 600, rainUntil: 1140 }

export function DemoRescue({
  trip,
  index,
  commit,
  refreshTrip,
  dismiss,
  rain,
}: {
  trip: DemoTrip
  index: number
  commit: (trip: DemoTrip, revision?: number) => Promise<boolean>
  refreshTrip: (expected: DemoTrip, latest: DemoTrip) => void
  dismiss: () => void
  rain?: RainPreview
}) {
  const pending = useRef<{
    id: string
    revision: number
    result: ReturnType<typeof rescuePlan>
  } | null>(null)
  const repository = useMemo<RescueRepository>(
    () => ({
      read: async () => {
        const current = await openDemoTrip()
        if (current.instanceId !== trip.instanceId || current.revision !== trip.revision) {
          pending.current = null
          refreshTrip(trip, current)
        }
        const input = demoScheduleInput(current, index)
        return {
          original: input.original,
          candidates: input.candidates,
          validVotes: current.votes,
          dayRevision: current.revision,
          scheduleRevision: current.revision,
        }
      },
      preview: async (event, context, selected) => {
        const current = await openDemoTrip()
        if (current.instanceId !== trip.instanceId || current.revision !== trip.revision)
          throw new Error('示範已有新版，請重新預覽。')
        const input = demoScheduleInput(current, index)
        if (
          selected.size > 20 ||
          input.candidates.some((c) => c.required && !selected.has(c.item.id))
        )
          throw new Error('救援候選最多 20 個，並須包含必去景點。')
        const result = rescuePlan(
          input.original,
          input.candidates.filter((c) => selected.has(c.item.id)),
          current.votes,
          event,
          context,
        )
        const id = crypto.randomUUID()
        pending.current = { id, revision: current.revision, result }
        return { id, result }
      },
      apply: async (id) => {
        const request = pending.current
        if (!request || request.id !== id) throw new Error('請重新產生救援預覽。')
        const current = await openDemoTrip()
        if (current.instanceId !== trip.instanceId || current.revision !== request.revision)
          throw new Error('示範版本已更新，未套用。')
        const days: DemoTrip['days'] = [...current.days]
        days[index] = composeRescueDay(current.days[index], request.result)
        if (!(await commit({ ...current, days }, request.revision)))
          throw new Error('本機救援尚未套用。')
        pending.current = null
      },
    }),
    [trip, index, commit, refreshTrip],
  )
  return (
    <RescueWorkspace
      repository={repository}
      day={demoDates[index]}
      timeZone="Asia/Taipei"
      inputRevision={trip.revision}
      latestRevision={trip.revision}
      connected
      simulation
      initialTime={index === 1 ? westBayRain : undefined}
      initialRain={rain}
      scope="本機"
      dismiss={dismiss}
      applied={dismiss}
    />
  )
}
