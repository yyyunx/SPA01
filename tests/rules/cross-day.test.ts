import {
  doc,
  getDocFromServer,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore'
import type { Firestore } from 'firebase/firestore'
import { describe, expect, it } from 'vitest'
import { decodePlace, savePlace } from '../../src/places/place-store'
import type { PlaceValues } from '../../src/places/place'
import { decodeSavedDay, newDay, saveDay, scheduledWeekday } from '../../src/scheduling/day-store'
import { applyMove, previewMove } from '../../src/scheduling/move-store'
import { asUser, privateTripFixture } from './trip-fixture'

const stop = {
  name: '博物館',
  kind: 'visit',
  placeId: null,
  location: { lat: 23, lng: 120 },
  minutes: 45,
  start: 600,
  opening: null,
}
const other = { ...stop, name: '市場', start: 540 }
const itemId = 'museum'

function calendarDay(
  day: number,
  revision: number,
  order: string[] = [],
  visits: Record<string, unknown> = {},
) {
  return {
    day,
    revision,
    timeZone: 'Asia/Taipei',
    order,
    visits,
    fixed: {},
    completed: {},
    config: {
      start: 540,
      end: 1080,
      mode: 'walking',
      origin: null,
      destination: null,
      overrides: [],
    },
    updatedAt: serverTimestamp(),
  }
}

function normalAddition(db: Firestore, tripId: string, data: ReturnType<typeof calendarDay>) {
  const root = doc(db, 'trips', tripId)
  return writeBatch(db)
    .set(doc(root, 'days', String(data.day)), data)
    .set(doc(root, 'meta', 'dayAdditions'), { day: data.day, updatedAt: serverTimestamp() })
}

function mutation(db: Firestore, tripId: string, day: number, toRevision = 0) {
  const root = doc(db, 'trips', tripId)
  const source = doc(root, 'days', String(day))
  const target = doc(root, 'days', String(day + 1))
  const move = {
    id: 'request-a',
    from: day,
    to: day + 1,
    itemId,
    bucket: 'visits',
    fromRevision: 1,
    toRevision,
  }
  const originUpdate = { ...calendarDay(day, 2), move }
  const otherVisits = toRevision ? { market: other } : {}
  const otherOrder = toRevision ? ['market'] : []
  function destination(value = stop) {
    return {
      ...calendarDay(day + 1, toRevision + 1, [...otherOrder, itemId], {
        ...otherVisits,
        [itemId]: { ...value, routeRevision: 1 },
      }),
      move,
    }
  }
  const commit = (value = stop) =>
    writeBatch(db).set(source, originUpdate).set(target, destination(value)).commit()
  return { source, target, originUpdate, destination, commit }
}

describe('跨日交易前後狀態配對', () => {
  it('七天皆有行程時仍可儲存全新的項目 ID', async () => {
    const { id, owner, tripData, complete } = privateTripFixture()
    const start = tripData.startDay
    tripData.endDay = start + 6
    await complete()
    const admin = asUser(undefined, true)
    const batch = writeBatch(admin)
    for (let offset = 0; offset < 7; offset++) {
      const key = `stop-${offset}`
      const day = start + offset
      batch.set(
        doc(admin, 'trips', id, 'days', String(day)),
        calendarDay(day, 1, [key], { [key]: stop }),
      )
    }
    await batch.commit()
    const day = doc(owner, 'trips', id, 'days', String(start))
    await normalAddition(
      owner,
      id,
      calendarDay(start, 2, ['stop-0', 'new-stop'], {
        'stop-0': stop,
        'new-stop': { ...other, start: 700 },
      }),
    ).commit()
    expect((await getDocFromServer(day)).data()?.order).toEqual(['stop-0', 'new-stop'])
  }, 25000)

  it('一般新增無法在同一筆交易複製項目至兩天，也無法預先登記日期', async () => {
    const { id, owner, tripData, complete } = privateTripFixture()
    await complete()
    const day = tripData.startDay
    const root = doc(owner, 'trips', id)
    const registration = doc(root, 'meta', 'dayAdditions')
    const from = doc(root, 'days', String(day))
    const to = doc(root, 'days', String(day + 1))
    const first = calendarDay(day, 1, [itemId], { [itemId]: stop })
    const second = calendarDay(day + 1, 1, [itemId], { [itemId]: stop })
    await expect(
      setDoc(registration, { day, updatedAt: serverTimestamp() }),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(normalAddition(owner, id, first).set(to, second).commit()).rejects.toMatchObject(
      { code: 'permission-denied' },
    )
    expect((await getDocFromServer(from)).exists()).toBe(false)
    expect((await getDocFromServer(to)).exists()).toBe(false)
    await normalAddition(owner, id, first).commit()
    await expect(setDoc(to, second)).rejects.toMatchObject({ code: 'permission-denied' })
  })

  it('確認時採目的日的真實收藏營業時間，休館維持兩日原狀', async () => {
    const { id, uid, owner, complete, tripData } = privateTripFixture()
    await complete()
    const day = tripData.startDay
    const placeId = 'gallery'
    const fromWeekday = scheduledWeekday(day)
    const toWeekday = scheduledWeekday(day + 1)
    const hours: PlaceValues['hours'] = {
      mon: null,
      tue: null,
      wed: null,
      thu: null,
      fri: null,
      sat: null,
      sun: null,
    }
    hours[fromWeekday] = [[570, 690]]
    hours[toWeekday] = []
    const place: PlaceValues = {
      name: stop.name,
      location: stop.location,
      category: 'culture',
      sourceUrl: '',
      notes: '',
      stayMinutes: 45,
      hours,
    }
    await savePlace(owner, id, uid, placeId, place)
    const draft = newDay()
    draft.items.push({
      id: itemId,
      name: place.name,
      location: place.location,
      placeId,
      start: 600,
      kind: 'visit',
      minutes: 45,
      opening: hours[fromWeekday],
    })
    await saveDay(owner, id, day, 'Asia/Taipei', 0, draft)
    const origin = doc(owner, 'trips', id, 'days', String(day))
    const source = decodeSavedDay((await getDocFromServer(origin)).data() ?? {}, String(day))
    const target = doc(owner, 'trips', id, 'days', String(day + 1))
    const closed = await previewMove(
      owner,
      id,
      source,
      day + 1,
      undefined,
      itemId,
      source.timeZone,
    )
    expect(closed.plan.canApply).toBe(false)
    await expect(applyMove(owner, id, closed)).rejects.toThrow('衝突')
    expect((await getDocFromServer(target)).exists()).toBe(false)
    expect((await getDocFromServer(origin)).data()?.order).toEqual([itemId])
    const current = decodePlace(
      placeId,
      (await getDocFromServer(doc(owner, 'trips', id, 'places', placeId))).data() ?? {},
    )
    await savePlace(
      owner,
      id,
      uid,
      placeId,
      { ...place, hours: { ...hours, [toWeekday]: [[600, 700]] } },
      current,
    )
    const open = await previewMove(owner, id, source, day + 1, undefined, itemId, source.timeZone)
    await applyMove(owner, id, open)
    const relocated = decodeSavedDay(
      (await getDocFromServer(target)).data() ?? {},
      String(day + 1),
    )
    expect(relocated.draft.items).toMatchObject([
      { id: itemId, opening: [[600, 700]], name: place.name },
    ])
    expect((await getDocFromServer(origin)).data()?.order).toEqual([])
  }, 25000)

  it('拒絕單邊、竄改名稱以及檢視者交易，成功時同一項目與兩日版本一起更新', async () => {
    const { id, owner, complete, tripData } = privateTripFixture()
    await complete()
    const day = tripData.startDay
    const plan = mutation(owner, id, day)
    await normalAddition(owner, id, calendarDay(day, 1, [itemId], { [itemId]: stop })).commit()
    await expect(setDoc(plan.source, plan.originUpdate)).rejects.toMatchObject({
      code: 'permission-denied',
    })
    await expect(setDoc(plan.target, plan.destination())).rejects.toMatchObject({
      code: 'permission-denied',
    })
    await expect(
      setDoc(plan.target, calendarDay(day + 1, 1, [itemId], { [itemId]: stop })),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(
      normalAddition(owner, id, calendarDay(day + 1, 1, [itemId], { [itemId]: stop }))
        .set(plan.source, calendarDay(day, 2))
        .commit(),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(plan.commit({ ...stop, name: '竄改' })).rejects.toMatchObject({
      code: 'permission-denied',
    })
    expect((await getDocFromServer(plan.source)).data()?.order).toEqual([itemId])
    expect((await getDocFromServer(plan.target)).exists()).toBe(false)
    const admin = asUser(undefined, true)
    const viewerId = crypto.randomUUID()
    await setDoc(doc(admin, 'trips', id, 'tripMembers', viewerId), {
      uid: viewerId,
      role: 'viewer',
      status: 'active',
      displayName: '檢視旅伴',
      photoUrl: '',
      joinedAt: serverTimestamp(),
    })
    await expect(mutation(asUser(viewerId), id, day).commit()).rejects.toMatchObject({
      code: 'permission-denied',
    })

    await plan.commit()
    expect((await getDocFromServer(plan.source)).data()).toMatchObject({
      revision: 2,
      order: [],
      visits: {},
    })
    expect((await getDocFromServer(plan.target)).data()).toMatchObject({
      revision: 1,
      order: [itemId],
      visits: { [itemId]: stop },
    })
  })

  it('目的日遭其他工作階段修改後，舊預覽不能移除來源項目', async () => {
    const { id, uid, owner, complete, tripData } = privateTripFixture()
    await complete()
    const day = tripData.startDay
    const stale = mutation(owner, id, day)
    await normalAddition(owner, id, calendarDay(day, 1, [itemId], { [itemId]: stop })).commit()
    const second = asUser(uid)
    await normalAddition(
      second,
      id,
      calendarDay(day + 1, 1, ['market'], { market: other }),
    ).commit()
    await expect(stale.commit()).rejects.toMatchObject({ code: 'permission-denied' })
    expect((await getDocFromServer(stale.source)).data()).toMatchObject({
      revision: 1,
      order: [itemId],
    })
    expect((await getDocFromServer(stale.target)).data()).toMatchObject({
      revision: 1,
      order: ['market'],
    })
    await mutation(owner, id, day, 1).commit()
    expect((await getDocFromServer(stale.target)).data()).toMatchObject({
      revision: 2,
      order: ['market', itemId],
    })
    await expect(
      updateDoc(stale.target, {
        revision: 3,
        move: { id: 'unexpected' },
        updatedAt: serverTimestamp(),
      }),
    ).rejects.toMatchObject({ code: 'permission-denied' })
  })
})
