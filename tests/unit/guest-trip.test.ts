import { expect, it } from 'vitest'
import {
  createGuestTrip,
  upsertGuestPlace,
  setGuestVote,
  guestScheduleInput,
} from '../../src/guest/guest-trip'
import { compareFairSchedules } from '../../src/scheduling/compare-schedules'
import { draftPlace, placeValues } from '../../src/places/PlaceEditor'
import type { TripValues } from '../../src/trips/trip-calendar'
import { decodeGuestTrip } from '../../src/guest/guest-validation'

const firstDay = Date.UTC(2026, 11, 4) / 86400000
const settings: TripValues = {
  name: '自己的台南行',
  destination: '台南',
  startDay: firstDay,
  endDay: firstDay + 1,
  timeZone: 'Asia/Taipei',
  coverUrl: '',
  description: '',
}

it('自訂訪客從空白建立，保留穩定匯入識別與每日版本，不帶入任何虛構成員或票數', () => {
  const trip = createGuestTrip(settings)
  expect(trip.kind).toBe('custom-guest')
  expect(trip.settings).toEqual(settings)
  expect(trip.revision).toBe(1)
  expect(trip.localId).not.toBe(createGuestTrip(settings).localId)
  expect(trip.places).toEqual([])
  expect(trip.votes).toEqual([])
  expect(trip.rescueHistory).toEqual([])
  expect(trip.days).toMatchObject([
    { day: firstDay, revision: 0, draft: { start: 540, end: 1080, items: [] } },
    { day: firstDay + 1, revision: 0, draft: { items: [] } },
  ])
  expect('members' in trip).toBe(false)
})

it('使用本人輸入景點與一人一票建立公平性輸入，編輯景點時保留匯入識別並更新輸入版本', () => {
  const original = createGuestTrip(settings)
  const museum = placeValues(
    draftPlace({ name: '自己想去的展館', location: { lat: 23, lng: 120 } }),
  )
  const garden = { ...museum, name: '自己選的公園' }
  let trip = upsertGuestPlace(original, 'museum', museum)
  trip = upsertGuestPlace(trip, 'garden', garden)
  trip = setGuestVote(trip, 'museum', true)
  trip = setGuestVote(trip, 'museum', true)
  expect(trip.localId).toBe(original.localId)
  expect(original.places).toEqual([])
  expect(trip.votes).toEqual([{ voterId: 'local-self', placeId: 'museum' }])
  const input = guestScheduleInput(trip, firstDay)
  expect(input.candidates.map(({ votes }) => votes).sort()).toEqual([0, 1])
  const result = compareFairSchedules(input.base, input.candidates, trip.votes, {
    date: input.date,
    viewerId: 'local-self',
  })
  expect(result.plans.length).toBeGreaterThan(0)
  for (const { plan } of result.plans) expect(plan.preferences.minimum).toBe(1)
  const edited = upsertGuestPlace(trip, 'museum', { ...museum, name: '更新後的展館' })
  expect(edited.revision).toBe(trip.revision + 1)
  expect(edited.places).toHaveLength(2)
  expect(
    guestScheduleInput(edited, firstDay).candidates.find(({ item }) => item.placeId === 'museum')
      ?.item.name,
  ).toBe('更新後的展館')
})

it.each(['closure', 'cancel', 'rain'])(
  '拒絕 %s 救援歷史缺少受影響項目，保留損壞來源供使用者處理',
  (kind) => {
    const trip = createGuestTrip(settings)
    const damaged = {
      ...trip,
      revision: 2,
      rescueHistory: [
        {
          id: 'history-1',
          day: firstDay,
          event: { kind, until: 660 },
          context: {
            day: firstDay,
            timeZone: 'Asia/Taipei',
            now: 600,
            location: { lat: 23, lng: 120 },
          },
          authorId: 'local-self',
          inputRevision: 1,
          dayRevision: 0,
          appliedRevision: 2,
          createdAt: 1000,
          cost: 0,
          changes: [],
        },
      ],
    }
    expect(() => decodeGuestTrip(damaged)).toThrow('原資料尚未覆寫或刪除')
  },
)
