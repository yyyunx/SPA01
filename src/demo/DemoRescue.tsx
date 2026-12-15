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
  dismiss,
  rain,
}: {
  trip: DemoTrip
  index: number
  commit: (trip: DemoTrip, revision?: number) => Promise<boolean>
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
        if (current.instanceId !== trip.instanceId || current.revision !== trip.revision)
          throw new Error('示範已有新版，請重新讀取。')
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
    [trip, index, commit],
  )
  return (
    <>
      <p className="notice">六事件均為本機虛構情境，使用正式救援演算法；不會同步到其他旅伴。</p>
      {index === 1 && (
        <p>
          示範下雨時可勾選西子灣。臨時休館可改選領事館；提前結束時，先把目前時間調到活動進行中，再填實際結束時間。
        </p>
      )}
      <RescueWorkspace
        repository={repository}
        day={demoDates[index]}
        timeZone="Asia/Taipei"
        inputRevision={trip.revision}
        latestRevision={trip.revision}
        connected
        initialTime={index === 1 ? westBayRain : undefined}
        initialRain={rain}
        scope="本機"
        dismiss={dismiss}
        applied={dismiss}
      />
    </>
  )
}
