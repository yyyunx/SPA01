import { createExpenseRecord } from '../finance/expense'
import type { ExpenseRecord } from '../finance/expense'
import { summarizeExpenses } from '../finance/settlement'
import type { SettlementPayment } from '../finance/settlement'
import type { PlaceValues } from '../places/place'
import { weekdayKeys } from '../places/place'
import type { PlaceVote } from '../places/vote-store'
import type { ScheduleCandidate } from '../scheduling/greedy-schedule'
import type { DayDraft, DayItem } from '../scheduling/manual-day'
import catalog from './flagship-places.json'
export interface DemoPlace extends PlaceValues {
  id: string
  mustVisit: boolean
  demoDay: number
  setting: 'indoor' | 'outdoor' | 'mixed'
}
export interface DemoMember {
  uid: string
  displayName: string
  preference: string
  status: 'active'
}
export interface DemoTrip {
  schema: 3
  kind: 'fictional-demo'
  instanceId: string
  revision: number
  members: DemoMember[]
  places: DemoPlace[]
  votes: PlaceVote[]
  days: [DayDraft, DayDraft, DayDraft]
  expenses: (ExpenseRecord & { id: string })[]
  budgetMinor: number
  personalBudgets: Record<string, number>
  repayments: SettlementPayment[]
}
const startDay = Math.floor(Date.UTC(2026, 11, 4) / 86400000)
export const demoDates = [startDay, startDay + 1, startDay + 2] as const
export const demoStories = [
  '從哈瑪星走訪駁二和鹽埕，晚上在愛河灣看港景。熱門景點得票較多，但有人想看壽山或蓮池潭。試試三種智慧排程方案和四法比較，看看走得少、排得多與照顧偏好的取捨。',
  '中山大學校園散步已完成。西子灣若下雨，開啟行程救援，選「突然下雨」並勾選西子灣風景區。保留 12:00 午餐，看看內惟藝術中心等室內候選如何接棒。',
  '在旗津老街集合，步行參觀燈塔和砲台，再逛海岸景點。返程前到旅費分帳，試著確認一筆還款，查看個人預算和結清結果。',
]
export function demoPlaceCatalog(): DemoPlace[] {
  return structuredClone(catalog) as DemoPlace[]
}
function visit(place: DemoPlace, day: number): DayItem {
  return {
    id: `demo-visit-${day}-${place.id}`,
    placeId: place.id,
    name: place.name,
    kind: 'visit',
    start: null,
    minutes: place.stayMinutes,
    location: place.location,
    opening: place.hours[weekdayKeys[(new Date(demoDates[day] * 86400000).getUTCDay() + 6) % 7]],
  }
}
export function createDemoTrip(): DemoTrip {
  const members: DemoMember[] = [
    {
      uid: 'demo-a',
      displayName: '小安（虛構）',
      preference: '攝影與海景',
      status: 'active',
    },
    { uid: 'demo-b', displayName: '小晴（虛構）', preference: '在地美食', status: 'active' },
    { uid: 'demo-c', displayName: '阿哲（虛構）', preference: '文創與藝術', status: 'active' },
    {
      uid: 'demo-d',
      displayName: '小禾（虛構）',
      preference: '歷史與古蹟',
      status: 'active',
    },
    {
      uid: 'demo-e',
      displayName: '慢慢（虛構）',
      preference: '戶外與自然，想走壽山或蓮池潭',
      status: 'active',
    },
  ]
  const places = demoPlaceCatalog(),
    byId = (id: number | string) => places.find((p) => p.id === `demo-khh-${id}`)!
  const preferences = [
    [6, 8, 1175, 1053, 84, 637, 165, 195, 182, 900, 1220, 180],
    [6, 'market', 8, 585, 1460, 1461, 1219, 181, 1217, 1234, 168],
    [6, 8, 1175, 226, 1216, 1234, 158, 161, 1217, 615, 1220, 601],
    [1215, 1216, 195, 353, 'campus', 161, 601, 259, 184, 179, 183, 182],
    [84, 1496, 11, 41, 164, 563, 616, 180],
  ]
  const votes = preferences.flatMap((ids, index) =>
    ids.map((id) => ({ voterId: members[index].uid, placeId: byId(id).id })),
  )
  const fixed = (
    id: string,
    name: string,
    start: number,
    minutes: number,
    place: number | string,
  ): DayItem => ({
    id,
    kind: 'fixed',
    placeId: null,
    name,
    start,
    minutes,
    location: byId(place).location,
    opening: null,
  })
  const base = (day: number): DayDraft => ({
    start: 540,
    end: [1170, 1140, 1080][day],
    mode: day === 1 ? 'driving' : 'walking',
    origin: {
      name: '哈瑪星集合點（示範）',
      location: byId(1215).location,
    },
    destination: null,
    items: [],
    overrides: [],
  })
  const days: DemoTrip['days'] = [
    {
      ...base(0),
      items: [
        fixed('demo-meet-0', '哈瑪星好友碰面（虛構）', 540, 15, 1215),
        visit(byId(1215), 0),
        fixed('demo-lunch', '鹽埕市場午餐（虛構訂位）', 720, 60, 'market'),
        visit(byId(6), 0),
        fixed('demo-stay-0', '愛河灣夜景與住宿集合（虛構）', 1110, 30, 1175),
      ],
    },
    {
      ...base(1),
      origin: { name: '中山大學校園集合點', location: byId('campus').location },
      items: [
        { ...visit(byId('campus'), 1), start: 540, completed: true },
        fixed('demo-lunch-1', '西子灣午餐（虛構訂位，不可移除）', 720, 60, 'campus'),
        visit(byId(165), 1),
        visit(byId(195), 1),
        fixed('demo-stay-1', '第二晚住宿集合（虛構，哈瑪星附近）', 1080, 30, 1215),
      ],
    },
    {
      ...base(2),
      origin: { name: '旗津老街集合點', location: byId(1219).location },
      items: [
        fixed('demo-checkout', '抵達旗津後集合（虛構）', 540, 10, 1219),
        visit(byId(1219), 2),
        visit(byId(182), 2),
        visit(byId(259), 2),
        fixed('demo-lunch-2', '旗津海產午餐（虛構訂位）', 750, 55, 1219),
        visit(byId(1220), 2),
        fixed('demo-return', '旗津老街返程集合（虛構）', 1020, 20, 1219),
      ],
    },
  ]
  const all = members.map((m) => m.uid)
  const values: [string, number, ExpenseRecord['category'], number, number[], number][] = [
    ['哈瑪星兩晚合住房費', 4200, 'stay', 0, [0, 1, 2, 3, 4], 0],
    ['鹽埕午餐', 750, 'food', 1, [0, 1, 2, 3, 4], 0],
    ['港邊晚餐', 900, 'food', 2, [0, 1, 2, 3, 4], 0],
    ['哈瑪星早餐', 325, 'food', 3, [0, 1, 2, 3, 4], 0],
    ['捷運及輕軌交通', 300, 'transport', 4, [0, 1, 2, 3, 4], 0],
    ['駁二展覽學生票', 400, 'activity', 1, [0, 1, 2, 4], 0],
    ['棧貳庫咖啡', 280, 'food', 2, [0, 2, 4], 0],
    ['鹽埕點心', 180, 'food', 0, [0, 1], 0],
    ['領事館參觀', 250, 'activity', 3, [0, 1, 2, 3, 4], 1],
    ['西子灣午餐', 800, 'food', 0, [0, 1, 2, 3, 4], 1],
    ['哈瑪星晚餐', 780, 'food', 1, [0, 1, 2, 3], 1],
    ['旗津早餐', 350, 'food', 2, [0, 1, 2, 3, 4], 2],
    ['鼓山旗津來回渡輪', 300, 'transport', 3, [0, 1, 2, 3, 4], 2],
    ['旗津小物代買', 240, 'shopping', 4, [2, 4], 2],
    ['校園附近飲料', 240, 'food', 0, [0, 1, 2, 3, 4], 1],
    ['旗津行李寄放', 100, 'other', 1, [0, 1, 2, 3, 4], 2],
    ['西子灣點心', 175, 'food', 3, [3, 4], 1],
    ['旗津海產分攤', 500, 'food', 2, [0, 1, 2, 3, 4], 2],
  ]
  const expenses = values.map(([title, amount, category, payer, participants, day], index) => ({
    id: 'demo-expense-' + index,
    ...createExpenseRecord(
      {
        title: title + '（虛構金額，非實際售價）',
        amountMinor: amount * 100,
        category,
        payerId: all[payer],
        participantIds: participants.map((i) => all[i]),
        spentDay: demoDates[day],
      },
      members,
      'TWD',
    ),
  }))
  const names = Object.fromEntries(members.map((m) => [m.uid, m.displayName]))
  const payment = (
    id: string,
    fromId: string,
    toId: string,
    amountMinor: number,
    status: string,
  ): SettlementPayment => ({
    id,
    fromId,
    toId,
    amountMinor,
    status,
    currency: 'TWD',
    reversesId: null,
    memberNames: { [fromId]: names[fromId], [toId]: names[toId] },
  })
  const net = summarizeExpenses(expenses, 'TWD').members.find((m) => m.uid === 'demo-e')!.balance
  const repayments = [
    payment('demo-partial', 'demo-d', 'demo-a', 25000, 'confirmed'),
    payment('demo-pending', 'demo-d', 'demo-a', 15000, 'pending'),
    payment('demo-settled', 'demo-e', 'demo-a', Number(-net), 'confirmed'),
  ]
  return {
    schema: 3,
    kind: 'fictional-demo',
    instanceId: crypto.randomUUID(),
    revision: 1,
    members,
    places,
    votes,
    days,
    expenses,
    budgetMinor: 1250000,
    personalBudgets: {
      'demo-a': 210000,
      'demo-b': 225000,
      'demo-c': 260000,
      'demo-d': 300000,
      'demo-e': 240000,
    },
    repayments,
  }
}
export function updateDemoVote(
  trip: DemoTrip,
  voterId: string,
  placeId: string,
  voted: boolean,
): DemoTrip {
  if (!trip.members.some((m) => m.uid === voterId) || !trip.places.some((p) => p.id === placeId))
    throw new Error('請選擇有效的示範旅伴與景點。')
  const votes = trip.votes.filter((v) => v.voterId !== voterId || v.placeId !== placeId)
  if (voted) votes.push({ voterId, placeId })
  return { ...trip, revision: trip.revision + 1, votes }
}
export function demoScheduleInput(trip: DemoTrip, day: number) {
  const original = trip.days[day],
    anchors = original.items.filter((i) => i.kind === 'fixed' || i.completed)
  const elsewhere = new Set(
    trip.days
      .filter((_, i) => i !== day)
      .flatMap((d) => d.items.flatMap((i) => (i.placeId ? [i.placeId] : []))),
  )
  const candidates: ScheduleCandidate[] = trip.places
    .filter((p) => !elsewhere.has(p.id) && !anchors.some((i) => i.placeId === p.id))
    .sort(
      (a, b) =>
        Number(b.demoDay === day) - Number(a.demoDay === day) ||
        Number(b.mustVisit) - Number(a.mustVisit),
    )
    .map((place) => ({
      item: {
        ...visit(place, day),
        id: original.items.find((i) => i.placeId === place.id)?.id ?? visit(place, day).id,
      },
      votes: trip.votes.filter((v) => v.placeId === place.id).length,
      required: place.mustVisit && place.demoDay === day,
    }))
  return {
    original,
    base: { ...original, items: anchors },
    candidates,
    date: { day: demoDates[day], timeZone: 'Asia/Taipei' },
  }
}
