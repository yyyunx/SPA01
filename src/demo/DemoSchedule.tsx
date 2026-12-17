import { LocalSchedule } from '../scheduling/LocalSchedule'
import { demoScheduleInput } from './demo-trip'
import { DemoRescue } from './DemoRescue'
import { demoTravelScenario } from './demo-travel-scenario'
import type { DemoTrip } from './demo-trip'

const dayTitles = [
  '哈瑪星・駁二・鹽埕',
  '中山大學・西子灣・打狗英國領事館',
  '旗津老街・燈塔・砲台',
]

export function DemoSchedule({
  trip,
  member,
  busy,
  commit,
  refreshRescueTrip,
}: {
  trip: DemoTrip
  member: string
  busy: boolean
  commit: (value: DemoTrip, expectedRevision?: number) => Promise<boolean>
  refreshRescueTrip: (expected: DemoTrip, latest: DemoTrip) => void
}) {
  return (
    <LocalSchedule
      revision={trip.revision}
      inputs={trip.days.map((_, index) => demoScheduleInput(trip, index))}
      dayTitles={dayTitles}
      places={trip.places}
      votes={trip.votes}
      member={member}
      busy={busy}
      scope="示範"
      destination="高雄"
      previewScenario={(draft, day) => demoTravelScenario(draft, trip.places, day)}
      rescue={(index, dismiss, rain) => (
        <DemoRescue trip={trip} index={index} commit={commit} refreshTrip={refreshRescueTrip} dismiss={dismiss} rain={rain} />
      )}
      persistDay={async (index, draft, revision) => {
        const days: DemoTrip['days'] = [...trip.days]
        days[index] = draft
        return commit({ ...trip, days }, revision)
      }}
    />
  )
}
