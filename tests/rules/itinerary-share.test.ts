import { expect, it } from 'vitest'
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore'
import { newDay, saveDay } from '../../src/scheduling/day-store'
import {
  confirmItineraryShare,
  readItineraryShare,
} from '../../src/sharing/itinerary-share-store'
import { asUser, privateTripFixture } from './trip-fixture'

it('分享讀取真正已存日程及來源版本，摘要不夾帶帳號或私人旅程備註', async () => {
  const { id, uid, owner, complete, tripData } = privateTripFixture()
  await complete()
  const draft = newDay()
  draft.items.push({
    id: 'lunch',
    name: '團體午餐',
    kind: 'fixed',
    start: 600,
    minutes: 60,
    placeId: null,
    location: null,
    opening: null,
  })
  await saveDay(owner, id, tripData.startDay, tripData.timeZone, 0, draft)
  const preview = await readItineraryShare(owner, id, uid, [tripData.startDay])
  expect(preview.source).toMatchObject({
    tripId: id,
    uid,
    days: [{ day: tripData.startDay, revision: 1 }],
  })
  expect(preview.summary).toMatchObject({
    title: '週末去台南',
    days: [{ items: [{ name: '團體午餐', starts: 600, ends: 660 }] }],
  })
  expect(JSON.stringify(preview.summary)).not.toContain('owner-private@example.test')
  expect(JSON.stringify(preview.summary)).not.toContain(uid)
})

it('有效檢視者可以分享共用行程，撤權後舊預覽不能送出；匿名及非成員不能讀取', async () => {
  const { id, owner, complete, tripData } = privateTripFixture()
  await complete()
  await saveDay(owner, id, tripData.startDay, tripData.timeZone, 0, newDay())
  const admin = asUser(undefined, true)
  const viewerId = crypto.randomUUID()
  const membership = doc(admin, 'trips', id, 'tripMembers', viewerId)
  await setDoc(membership, {
    uid: viewerId,
    role: 'viewer',
    status: 'active',
    displayName: '同行者',
    photoUrl: '',
    joinedAt: serverTimestamp(),
  })
  const viewer = asUser(viewerId)
  const preview = await readItineraryShare(viewer, id, viewerId, [tripData.startDay])
  expect(await confirmItineraryShare(viewer, preview)).toMatchObject({ title: '週末去台南' })
  await expect(
    readItineraryShare(asUser(), id, viewerId, [tripData.startDay]),
  ).rejects.toMatchObject({ code: 'permission-denied' })
  await expect(
    readItineraryShare(asUser(crypto.randomUUID()), id, viewerId, [tripData.startDay]),
  ).rejects.toMatchObject({ code: 'permission-denied' })
  await updateDoc(membership, { status: 'removed' })
  await expect(confirmItineraryShare(viewer, preview)).rejects.toMatchObject({
    code: 'permission-denied',
  })
})

it('預覽後正式日程更新，送出前必須重新從伺服器確認並拒絕舊版', async () => {
  const { id, uid, owner, complete, tripData } = privateTripFixture()
  await complete()
  const draft = newDay()
  draft.items.push({
    id: 'lunch',
    name: '團體午餐',
    kind: 'fixed',
    start: 600,
    minutes: 60,
    placeId: null,
    location: null,
    opening: null,
  })
  await saveDay(owner, id, tripData.startDay, tripData.timeZone, 0, draft)
  const preview = await readItineraryShare(owner, id, uid, [tripData.startDay])
  expect(await confirmItineraryShare(owner, preview)).toEqual(preview.summary)
  await saveDay(owner, id, tripData.startDay, tripData.timeZone, 1, {
    ...draft,
    items: [{ ...draft.items[0], minutes: 90 }],
  })
  await expect(confirmItineraryShare(owner, preview)).rejects.toThrow(
    '共用行程已有變更，請重新預覽。',
  )
  const next = await readItineraryShare(owner, id, uid, [tripData.startDay])
  expect(await confirmItineraryShare(owner, next)).toMatchObject({
    days: [{ items: [{ ends: 690 }] }],
  })
  await expect(
    confirmItineraryShare(owner, {
      ...next,
      summary: { ...next.summary, title: '不應信任的前端替換文字' },
    }),
  ).rejects.toThrow('共用行程已有變更，請重新預覽。')
  await updateDoc(doc(owner, 'trips', id), {
    description: '剛修改的私人備註',
    updatedAt: serverTimestamp(),
  })
  await expect(confirmItineraryShare(owner, next)).rejects.toThrow(
    '共用行程已有變更，請重新預覽。',
  )
})
