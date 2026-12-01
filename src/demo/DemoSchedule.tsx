import { LocalSchedule } from '../scheduling/LocalSchedule'
import { demoScheduleInput } from './demo-trip'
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
      inputs={[demoScheduleInput(trip, 0), demoScheduleInput(trip, 1)]}
      places={trip.places}
      votes={trip.votes}
      member={member}
      busy={busy}
      scope="示範"
      destination="台南"
      persistDay={async (index, draft, revision) => {
        const days: DemoTrip['days'] = [...trip.days]
        days[index] = draft
        return commit({ ...trip, days }, revision)
      }}
    />
  )
}
