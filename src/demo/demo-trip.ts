import { createExpenseRecord } from '../finance/expense'
import type { ExpenseRecord } from '../finance/expense'
import { summarizeExpenses } from '../finance/settlement'
import type { SettlementPayment } from '../finance/settlement'
import type { PlaceValues } from '../places/place'
import type { PlaceVote } from '../places/vote-store'
import type { ScheduleCandidate } from '../scheduling/greedy-schedule'
import type { DayDraft, DayItem } from '../scheduling/manual-day'
import catalog from './flagship-places.json'
export interface DemoPlace extends PlaceValues {
  id: string
  mustVisit: boolean
  demoDay: number
}
export interface DemoMember {
  uid: string
  displayName: string
  preference: string
  status: 'active'
}
export interface DemoTrip {
  schema: 2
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
  '旅行前 → DAY 1：小安想吃、阿哲想買，小晴想看古蹟；小禾想去較遠的台江遊客中心。只看總票數可能漏掉自然派。試試智慧排程，比較三種行程方案與四法基準，看看每位旅伴的偏好滿足率。',
  'DAY 2：安平散步遇上下雨？試試行程救援，手選漁光島等戶外景點，保留 12:00 午餐訂位，觀察替代景點、移動與變動成本。六種事件都可操作；每次最多 20 候選。',
  'DAY 3：博物館與返程前對帳。查看個人預算與消費 Dashboard，切換虛構角色登記／確認本機還款，讓現有分帳器重新計算剩餘建議。',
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
    opening: null,
  }
}
export function createDemoTrip(): DemoTrip {
  const members: DemoMember[] = [
    {
      uid: 'demo-a',
      displayName: '小安（虛構）',
      preference: '美食與人氣街區',
      status: 'active',
    },
    { uid: 'demo-b', displayName: '小晴（虛構）', preference: '古蹟與博物館', status: 'active' },
    { uid: 'demo-c', displayName: '阿哲（虛構）', preference: '購物與文創', status: 'active' },
    {
      uid: 'demo-d',
      displayName: '小禾（虛構）',
      preference: '自然與戶外，想去較遠的台江遊客中心',
      status: 'active',
    },
    {
      uid: 'demo-e',
      displayName: '慢慢（虛構）',
      preference: '悠閒散步與少移動',
      status: 'active',
    },
  ]
  const places = demoPlaceCatalog(),
    byId = (id: number) => places.find((p) => p.id === `demo-place-${id}`)!
  const preferences = [
    [674, 739, 800, 740, 1345, 1351, 5572, 812, 6109, 6110, 671],
    [
      674, 800, 680, 759, 758, 792, 692, 669, 681, 697, 671, 806, 687, 786, 691, 673, 572, 573,
      766, 816,
    ],
    [739, 740, 773, 1345, 1351, 812, 816, 5572, 6109, 6110],
    [797, 1324, 810, 5520, 5812, 805, 651],
    [739, 760, 810, 651, 571, 5520, 805],
  ]
  const votes = preferences.flatMap((ids, index) =>
    ids.map((id) => ({ voterId: members[index].uid, placeId: byId(id).id })),
  )
  const fixed = (
    id: string,
    name: string,
    start: number,
    minutes: number,
    place: number,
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
    end: day === 2 ? 1080 : 1140,
    mode: day === 0 ? 'walking' : 'driving',
    origin: {
      name: '虛構住宿集合點（林百貨附近，非真實旅宿座標）',
      location: byId(739).location,
    },
    destination: null,
    items: [],
    overrides: [],
  })
  const days: DemoTrip['days'] = [
    {
      ...base(0),
      items: [
        fixed('demo-meet-0', '好友抵達集合（虛構）', 540, 15, 739),
        visit(byId(739), 0),
        fixed('demo-lunch', '午餐集合（虛構訂位）', 720, 60, 739),
        visit(byId(674), 0),
        fixed('demo-stay-0', '第一晚住宿入住（虛構，林百貨附近）', 960, 30, 739),
      ],
    },
    {
      ...base(1),
      origin: { name: '安平老街集合點', location: byId(812).location },
      items: [
        fixed('demo-meet-1', '安平早晨集合（虛構）', 540, 15, 812),
        visit(byId(806), 1),
        visit(byId(5520), 1),
        fixed('demo-lunch-1', '安平餐廳午餐（虛構訂位，不可移除）', 720, 60, 812),
        visit(byId(810), 1),
        fixed('demo-stay-1', '第二晚住宿集合（虛構，林百貨附近）', 1080, 30, 739),
      ],
    },
    {
      ...base(2),
      items: [
        fixed('demo-checkout', '退房集合（虛構）', 540, 15, 739),
        visit(byId(572), 2),
        fixed('demo-lunch-2', '博物館周邊午餐（虛構訂位）', 720, 60, 572),
        fixed('demo-return', '返程集合（虛構，保安車站）', 1020, 20, 571),
      ],
    },
  ]
  const all = members.map((m) => m.uid)
  const values: [string, number, ExpenseRecord['category'], number, number[], number][] = [
    ['兩晚合住房費', 6000, 'stay', 0, [0, 1, 2, 3, 4], 0],
    ['第一天午餐', 1500, 'food', 1, [0, 1, 2, 3, 4], 0],
    ['第一天晚餐', 2200, 'food', 2, [0, 1, 2, 3, 4], 0],
    ['早餐', 500, 'food', 3, [0, 1, 2, 3, 4], 0],
    ['共乘車資', 600, 'transport', 4, [0, 1, 2, 3, 4], 0],
    ['博物館活動', 1800, 'activity', 1, [0, 1, 2, 4], 2],
    ['咖啡', 400, 'food', 2, [0, 2, 4], 0],
    ['小吃', 300, 'food', 0, [0, 1], 0],
    ['停車', 200, 'transport', 3, [1, 3], 1],
    ['第二天午餐', 1800, 'food', 0, [0, 1, 2, 3, 4], 1],
    ['第二天晚餐', 2000, 'food', 1, [0, 1, 2, 3], 1],
    ['第三天早餐', 500, 'food', 2, [0, 1, 2, 3, 4], 2],
    ['第三天共乘', 500, 'transport', 3, [0, 2, 3], 2],
    ['紀念品代買', 600, 'shopping', 4, [2, 4], 2],
    ['飲料', 300, 'food', 0, [0, 1, 2, 3, 4], 1],
    ['行李寄放', 100, 'other', 1, [0, 1, 2, 3, 4], 2],
    ['下午茶', 200, 'food', 3, [3, 4], 1],
    ['返程交通', 1600, 'transport', 2, [0, 1, 2, 3, 4], 2],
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
    payment('demo-partial', 'demo-d', 'demo-a', 50000, 'confirmed'),
    payment('demo-pending', 'demo-d', 'demo-a', 30000, 'pending'),
    payment('demo-settled', 'demo-e', 'demo-a', Number(-net), 'confirmed'),
  ]
  return {
    schema: 2,
    kind: 'fictional-demo',
    instanceId: crypto.randomUUID(),
    revision: 1,
    members,
    places,
    votes,
    days,
    expenses,
    budgetMinor: 2500000,
    personalBudgets: {
      'demo-a': 350000,
      'demo-b': 600000,
      'demo-c': 450000,
      'demo-d': 700000,
      'demo-e': 380000,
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
