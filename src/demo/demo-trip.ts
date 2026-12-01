import { createExpenseRecord } from '../finance/expense'
import type { ExpenseRecord } from '../finance/expense'
import { searchDemoPlaces } from '../places/demo-places'
import type { PlaceValues } from '../places/place'
import type { PlaceVote } from '../places/vote-store'
import type { ScheduleCandidate } from '../scheduling/greedy-schedule'
import type { DayDraft, DayItem } from '../scheduling/manual-day'

export interface DemoPlace extends PlaceValues {
  id: string
  mustVisit: boolean
}
export interface DemoMember {
  uid: string
  displayName: string
  status: 'active'
}
export interface DemoTrip {
  schema: 1
  kind: 'fictional-demo'
  instanceId: string
  revision: number
  members: DemoMember[]
  places: DemoPlace[]
  votes: PlaceVote[]
  days: [DayDraft, DayDraft]
  expenses: (ExpenseRecord & { id: string })[]
  budgetMinor: number
}

const demoStartDay = Math.floor(Date.UTC(2026, 11, 4) / 86400000)
export const demoDates = [demoStartDay, demoStartDay + 1] as const
const timeZone = 'Asia/Taipei'

function visit(place: DemoPlace, day: number): DayItem {
  return {
    id: `demo-visit-${day}-${place.id}`,
    placeId: place.id,
    name: place.name,
    kind: 'visit',
    start: null,
    minutes: place.stayMinutes,
    location: place.location,
    opening: null,
  }
}

export function demoPlaceCatalog(): DemoPlace[] {
  return ['安平古堡', '赤崁樓', '安平樹屋', '奇美博物館', '原林百貨', '四草綠色隧道'].map(
    (name, index) => {
      const source = searchDemoPlaces(name, '')[0]
      if (!source) throw new Error('示範景點來源遺失。')
      return {
        id: `demo-place-${source.id}`,
        name: source.name,
        location: source.location,
        category: source.category,
        sourceUrl: source.sourceUrl,
        stayMinutes: index === 4 ? 45 : 60,
        notes: '虛構示範情境；停留時間為示範設定，營業資訊待自行確認。',
        mustVisit: index === 1,
        hours: { mon: null, tue: null, wed: null, thu: null, fri: null, sat: null, sun: null },
      }
    },
  )
}

export function createDemoTrip(): DemoTrip {
  const members: DemoMember[] = [
    { uid: 'demo-a', displayName: '小安（虛構）', status: 'active' },
    { uid: 'demo-b', displayName: '小晴（虛構）', status: 'active' },
    { uid: 'demo-c', displayName: '阿哲（虛構）', status: 'active' },
  ]
  const places = demoPlaceCatalog().slice(0, 5)
  const votes = [
    [0, 1],
    [2, 4],
    [0, 3],
  ].flatMap((choices, index) =>
    choices.map((choice) => ({ voterId: members[index].uid, placeId: places[choice].id })),
  )
  const base: DayDraft = {
    start: 540,
    end: 1080,
    mode: 'walking',
    origin: { name: places[1].name, location: places[1].location },
    destination: null,
    items: [],
    overrides: [],
  }
  const lunch: DayItem = {
    id: 'demo-lunch',
    placeId: null,
    kind: 'fixed',
    name: '午餐集合（虛構訂位）',
    location: places[4].location,
    minutes: 60,
    start: 720,
    opening: null,
  }
  const participantIds = members.map(({ uid }) => uid)
  const expenses = [
    {
      id: 'demo-expense-stay',
      ...createExpenseRecord(
        {
          title: '一晚住宿（虛構）',
          amountMinor: 180000,
          category: 'stay',
          payerId: 'demo-a',
          participantIds,
          spentDay: demoDates[0],
        },
        members,
        'TWD',
      ),
    },
    {
      id: 'demo-expense-food',
      ...createExpenseRecord(
        {
          title: '午餐（虛構）',
          amountMinor: 90000,
          category: 'food',
          payerId: 'demo-b',
          participantIds,
          spentDay: demoDates[0],
        },
        members,
        'TWD',
      ),
    },
  ]
  return {
    schema: 1,
    kind: 'fictional-demo',
    instanceId: crypto.randomUUID(),
    revision: 1,
    members,
    places,
    votes,
    days: [
      { ...base, items: [visit(places[4], 0), lunch, visit(places[0], 0)] },
      {
        ...base,
        origin: { name: places[0].name, location: places[0].location },
        items: [visit(places[2], 1)],
      },
    ],
    expenses,
    budgetMinor: 600000,
  }
}

export function updateDemoVote(
  trip: DemoTrip,
  voterId: string,
  placeId: string,
  voted: boolean,
): DemoTrip {
  if (
    !trip.members.some(({ uid }) => uid === voterId) ||
    !trip.places.some(({ id }) => id === placeId)
  )
    throw new Error('請選擇有效的示範旅伴與景點。')
  const votes = trip.votes.filter((vote) => vote.voterId !== voterId || vote.placeId !== placeId)
  if (voted) votes.push({ voterId, placeId })
  return { ...trip, revision: trip.revision + 1, votes }
}

export function demoScheduleInput(trip: DemoTrip, day: 0 | 1) {
  const original = trip.days[day]
  const anchors = original.items.filter((item) => item.kind === 'fixed' || item.completed)
  const locked = new Set(anchors.flatMap(({ placeId }) => placeId ?? []))
  const candidates: ScheduleCandidate[] = trip.places
    .filter(({ id }) => !locked.has(id))
    .map((place) => ({
      item: {
        ...visit(place, day),
        id:
          original.items.find((item) => item.kind === 'visit' && item.placeId === place.id)?.id ??
          visit(place, day).id,
      },
      votes: trip.votes.filter(({ placeId }) => placeId === place.id).length,
      required: place.mustVisit,
    }))
  return {
    original,
    base: { ...original, items: anchors },
    candidates,
    date: { day: demoDates[day], timeZone },
  }
}
