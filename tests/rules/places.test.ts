import {
  collection,
  doc,
  getDocFromServer,
  getDocsFromServer,
  increment,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore'
import type { Firestore } from 'firebase/firestore'
import { describe, expect, it } from 'vitest'
import { asUser, privateTripFixture } from './trip-fixture'

function writePlace(db: Firestore, tripId: string, uid: string, placeId: string, count: number) {
  const root = doc(db, 'trips', tripId)
  const now = serverTimestamp()
  return writeBatch(db)
    .set(doc(root, 'places', placeId), {
      name: '收藏測試景點',
      category: 'culture',
      location: { lat: 23.00092, lng: 120.16062 },
      sourceUrl: '',
      notes: '',
      stayMinutes: 45,
      hours: {
        mon: [],
        tue: [
          { start: 510, end: 720 },
          { start: 780, end: 1050 },
        ],
        wed: null,
        thu: null,
        fri: null,
        sat: null,
        sun: null,
      },
      mustVisit: false,
      createdBy: uid,
      createdAt: now,
      updatedAt: now,
    })
    .set(doc(root, 'meta', 'placeCapacity'), { count, placeId, delta: 1, updatedAt: now })
    .update(doc(root, 'meta', 'scheduleInputs'), {
      revision: increment(1),
      updatedAt: now,
      mutation: { kind: 'place', sourceId: placeId, operation: 'create' },
    })
    .commit()
}

describe('私人旅程景點收藏', () => {
  it('編輯者可原子收藏，檢視者只可讀，非成員與匿名都無存取權', async () => {
    const { id, owner, revision, complete } = privateTripFixture()
    await complete()
    const admin = asUser(undefined, true)
    const editor = crypto.randomUUID()
    const viewer = crypto.randomUUID()
    for (const [uid, role] of [
      [editor, 'editor'],
      [viewer, 'viewer'],
    ]) {
      await setDoc(doc(admin, 'trips', id, 'tripMembers', uid), {
        uid,
        role,
        status: 'active',
        displayName: role,
        photoUrl: '',
        joinedAt: serverTimestamp(),
      })
    }
    await writePlace(asUser(editor), id, editor, 'place-1', 1)
    expect(
      (await getDocsFromServer(collection(asUser(viewer), 'trips', id, 'places'))).size,
    ).toBe(1)
    const saved = doc(owner, 'trips', id, 'places', 'place-1')
    expect((await getDocFromServer(saved)).data()).toMatchObject({
      name: '收藏測試景點',
      mustVisit: false,
    })
    expect((await getDocFromServer(revision)).data()?.revision).toBe(1)
    await updateDoc(saved, { notes: '集合時打電話', updatedAt: serverTimestamp() })
    const mapsUrl = 'https://www.google.com/maps/search/?api=1&query=23,120'
    await updateDoc(saved, { address: '測試地址', mapsUrl, updatedAt: serverTimestamp() })
    const viewerPlace = doc(asUser(viewer), 'trips', id, 'places', 'place-1')
    expect((await getDocFromServer(viewerPlace)).data()).toMatchObject({ address: '測試地址', mapsUrl })
    await expect(updateDoc(viewerPlace, { mapsUrl: '', updatedAt: serverTimestamp() }))
      .rejects.toMatchObject({ code: 'permission-denied' })
    for (const invalid of [
      { mapsUrl: 'https://www.google.com.evil.example/maps/place/1' },
      { mapsUrl: 'javascript:alert(1)' },
      { mapsUrl: 'https://www.google.com/url?q=example.com' },
      { address: 'x'.repeat(241) },
    ]) {
      await expect(updateDoc(saved, { ...invalid, updatedAt: serverTimestamp() }))
        .rejects.toMatchObject({ code: 'permission-denied' })
    }
    expect((await getDocFromServer(revision)).data()?.revision).toBe(1)
    await expect(
      updateDoc(saved, { stayMinutes: 55, updatedAt: serverTimestamp() }),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    await writeBatch(owner)
      .update(saved, { stayMinutes: 55, updatedAt: serverTimestamp() })
      .update(revision, {
        revision: increment(1),
        updatedAt: serverTimestamp(),
        mutation: { kind: 'place', sourceId: 'place-1', operation: 'edit' },
      })
      .commit()
    expect((await getDocFromServer(revision)).data()?.revision).toBe(2)
    await expect(writePlace(asUser(viewer), id, viewer, 'place-2', 2)).rejects.toMatchObject({
      code: 'permission-denied',
    })
    await expect(
      getDocFromServer(doc(asUser(), 'trips', id, 'places', 'place-1')),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(
      getDocFromServer(doc(asUser(crypto.randomUUID()), 'trips', id, 'places', 'place-1')),
    ).rejects.toMatchObject({ code: 'permission-denied' })
  })

  it('多人競爭最後一個名額只會成功一筆，容量和排程版本不得單獨跳號', async () => {
    const { id, uid, owner, revision, complete } = privateTripFixture()
    await complete()
    const admin = asUser(undefined, true)
    await setDoc(doc(admin, 'trips', id, 'meta', 'placeCapacity'), {
      count: 59,
      placeId: 'fixture',
      delta: 1,
      updatedAt: serverTimestamp(),
    })
    const editorUid = crypto.randomUUID()
    await setDoc(doc(admin, 'trips', id, 'tripMembers', editorUid), {
      uid: editorUid,
      role: 'editor',
      status: 'active',
      displayName: '共同規劃旅伴',
      photoUrl: '',
      joinedAt: serverTimestamp(),
    })
    const results = await Promise.allSettled([
      writePlace(owner, id, uid, 'place-a', 60),
      writePlace(asUser(editorUid), id, editorUid, 'place-b', 60),
    ])
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    const lastPlaceCount = doc(owner, 'trips', id, 'meta', 'placeCapacity')
    expect((await getDocFromServer(lastPlaceCount)).data()?.count).toBe(60)
    expect((await getDocFromServer(revision)).data()?.revision).toBe(1)
    await expect(
      updateDoc(revision, {
        revision: increment(1),
        updatedAt: serverTimestamp(),
        mutation: { kind: 'place', sourceId: 'place-c', operation: 'create' },
      }),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(writePlace(owner, id, uid, 'place-c', 61)).rejects.toMatchObject({
      code: 'permission-denied',
    })
    await expect(
      setDoc(lastPlaceCount, {
        count: 59,
        placeId: 'place-c',
        delta: -1,
        updatedAt: serverTimestamp(),
      }),
    ).rejects.toMatchObject({ code: 'permission-denied' })
  })
})
