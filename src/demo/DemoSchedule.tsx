import { LocalSchedule } from '../scheduling/LocalSchedule'
import { demoScheduleInput, demoStories } from './demo-trip'
import { DemoRescue } from './DemoRescue'
import type { DemoTrip } from './demo-trip'

export function DemoSchedule({
  trip,
  member,
  busy,
  commit,
}: {
  trip: DemoTrip
  member: string
  busy: boolean
  commit: (value: DemoTrip, expectedRevision?: number) => Promise<boolean>
}) {
  return (
    <LocalSchedule
      revision={trip.revision}
      inputs={trip.days.map((_, index) => demoScheduleInput(trip, index))}
      dayHints={demoStories}
      places={trip.places}
      votes={trip.votes}
      member={member}
      busy={busy}
      scope="示範"
      destination="台南"
      rescue={(index, dismiss) => (
        <DemoRescue trip={trip} index={index} commit={commit} dismiss={dismiss} />
      )}
      persistDay={async (index, draft, revision) => {
        const days: DemoTrip['days'] = [...trip.days]
        days[index] = draft
        return commit({ ...trip, days }, revision)
      }}
    />
  )
}
