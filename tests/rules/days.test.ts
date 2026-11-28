import {
  doc,
  getDocFromServer,
  increment,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore'
import { describe, expect, it } from 'vitest'
import { decodePlace, savePlace } from '../../src/places/place-store'
import type { PlaceValues } from '../../src/places/place'
import { newDay, saveDay, scheduledWeekday } from '../../src/scheduling/day-store'
import { asUser, privateTripFixture } from './trip-fixture'

function dayData(day: number, revision = 1, timeZone = 'Asia/Taipei') {
  return {
    day,
    timeZone,
    revision,
    config: {
      start: 540,
      end: 1080,
      mode: 'walking',
      origin: null,
      destination: null,
      overrides: [],
    },
    fixed: {},
    completed: {},
    visits: {},
    order: [],
    updatedAt: serverTimestamp(),
  }
}

describe('私人旅程每日行程', () => {
  it('其他工作階段關閉營業窗口後，舊草稿不得發布', async () => {
    const { id, uid, owner, complete, tripData } = privateTripFixture()
    await complete()
    const day = tripData.startDay
    const weekday = scheduledWeekday(day)
    const placeId = 'team-museum'
    const hours: PlaceValues['hours'] = {
      mon: null,
      tue: null,
      wed: null,
      thu: null,
      fri: null,
      sat: null,
      sun: null,
    }
    hours[weekday] = [[600, 720]]
    const place: PlaceValues = {
      name: '美術館',
      category: 'culture',
      location: { lat: 23, lng: 120 },
      sourceUrl: '',
      notes: '',
      stayMinutes: 45,
      hours,
    }
    await savePlace(owner, id, uid, placeId, place)
    const second = asUser(uid)
    const savedPlace = await getDocFromServer(doc(second, 'trips', id, 'places', placeId))
    await savePlace(
      second,
      id,
      uid,
      placeId,
      { ...place, hours: { ...hours, [weekday]: [] } },
      decodePlace(placeId, savedPlace.data()!),
    )
    const draft = newDay()
    draft.items.push({
      id: 'gallery',
      placeId,
      kind: 'visit',
      name: place.name,
      minutes: 45,
      start: null,
      location: place.location,
      opening: hours[weekday],
    })
    await expect(saveDay(owner, id, day, 'Asia/Taipei', 0, draft)).rejects.toMatchObject({
      message: expect.stringContaining('景點資料已更新'),
      draft: { items: [expect.objectContaining({ opening: [] })] },
    })
    expect((await getDocFromServer(doc(owner, 'trips', id, 'days', String(day)))).exists()).toBe(
      false,
    )
  })

  it('只有可編排成員能儲存旅程日期內的版本，舊版與不完整的項目索引會被拒絕', async () => {
    const { id, owner, complete, tripData } = privateTripFixture()
    await complete()
    const day = tripData.startDay
    const reference = doc(owner, 'trips', id, 'days', String(day))
    const admin = asUser(undefined, true)
    const viewer = crypto.randomUUID()
    const outsider = asUser(crypto.randomUUID())
    await setDoc(doc(admin, 'trips', id, 'tripMembers', viewer), {
      uid: viewer,
      role: 'viewer',
      status: 'active',
      displayName: '檢視旅伴',
      photoUrl: '',
      joinedAt: serverTimestamp(),
    })
    const viewerDay = doc(asUser(viewer), 'trips', id, 'days', String(day))
    await expect(setDoc(viewerDay, dayData(day))).rejects.toMatchObject({
      code: 'permission-denied',
    })
    await expect(
      setDoc(doc(owner, 'trips', id, 'days', String(day - 1)), dayData(day - 1)),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(
      setDoc(reference, { ...dayData(day), order: ['find-me'] }),
    ).rejects.toMatchObject({ code: 'permission-denied' })

    await setDoc(reference, dayData(day))
    expect((await getDocFromServer(viewerDay)).data()?.revision).toBe(1)
    await expect(
      getDocFromServer(doc(outsider, 'trips', id, 'days', String(day))),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(setDoc(reference, dayData(day, 3))).rejects.toMatchObject({
      code: 'permission-denied',
    })
    await setDoc(reference, dayData(day, 2))
    await expect(setDoc(reference, dayData(day, 2))).rejects.toMatchObject({
      code: 'permission-denied',
    })
    expect((await getDocFromServer(reference)).data()?.revision).toBe(2)
  })

  it('非空日程須保留，清空後可縮日期，改時區須同時更新日程版本', async () => {
    const { id, owner, complete, tripData, trip, revision } = privateTripFixture()
    await complete()
    const day = tripData.startDay
    const reference = doc(owner, 'trips', id, 'days', String(day))
    await writeBatch(owner)
      .set(reference, {
        ...dayData(day),
        order: ['museum'],
        visits: {
          museum: {
            name: '美術館',
            placeId: null,
            kind: 'visit',
            location: null,
            minutes: 45,
            start: 540,
            opening: null,
          },
        },
      })
      .set(doc(owner, 'trips', id, 'meta', 'dayAdditions'), {
        day,
        updatedAt: serverTimestamp(),
      })
      .commit()
    function updateSettings(value: Record<string, unknown>, migrate = false) {
      const now = serverTimestamp()
      const batch = writeBatch(owner)
        .update(trip, { ...value, updatedAt: now })
        .update(revision, {
          revision: increment(1),
          updatedAt: now,
          mutation: { kind: 'trip-settings', sourceId: id, operation: 'update' },
        })
      if (migrate)
        batch.update(reference, { timeZone: value.timeZone, revision: 2, updatedAt: now })
      return batch.commit()
    }
    await expect(updateSettings({ startDay: day + 1 })).rejects.toMatchObject({
      code: 'permission-denied',
    })
    await expect(updateSettings({ timeZone: 'Asia/Tokyo' })).rejects.toMatchObject({
      code: 'permission-denied',
    })
    await updateSettings({ endDay: day + 3 })
    expect((await getDocFromServer(trip)).data()?.endDay).toBe(day + 3)
    expect((await getDocFromServer(revision)).data()?.revision).toBe(1)
    await updateSettings({ timeZone: 'Asia/Tokyo' }, true)
    expect((await getDocFromServer(reference)).data()).toMatchObject({
      timeZone: 'Asia/Tokyo',
      revision: 2,
      order: ['museum'],
    })
    await setDoc(reference, dayData(day, 3, 'Asia/Tokyo'))
    await updateSettings({ startDay: day + 1 })
    expect((await getDocFromServer(trip)).data()?.startDay).toBe(day + 1)
    expect((await getDocFromServer(revision)).data()?.revision).toBe(3)
  })
})
