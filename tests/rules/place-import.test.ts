import {
  collection,
  doc,
  getDocFromServer,
  getDocsFromServer,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore'
import { expect, it } from 'vitest'
import { draftPlace, placeValues } from '../../src/places/PlaceEditor'
import {
  decodePlace,
  encodePlace,
  removePlace,
  saveImportedPlace,
  savePlace,
} from '../../src/places/place-store'
import { asUser, privateTripFixture } from './trip-fixture'

it('批次列與收藏、容量及輸入版本原子保存，同列重送只有一次入帳', async () => {
  const { id, uid, owner, revision, complete } = privateTripFixture()
  await complete()
  const row = { batchId: crypto.randomUUID(), rowIndex: 0, placeId: crypto.randomUUID() }
  const value = placeValues({ ...draftPlace(), name: '自己輸入的展館' })
  expect(await saveImportedPlace(owner, id, uid, row, value)).toBe('saved')
  expect(await saveImportedPlace(owner, id, uid, row, value)).toBe('already-imported')
  expect(
    (await getDocFromServer(doc(owner, 'trips', id, 'places', row.placeId))).data(),
  ).toMatchObject({ name: '自己輸入的展館', location: null })
  expect(
    (
      await getDocFromServer(doc(owner, 'trips', id, 'placeImportRows', `${row.batchId}_0`))
    ).data(),
  ).toMatchObject({ actorId: uid, placeId: row.placeId, rowIndex: 0 })
  expect(
    (await getDocFromServer(doc(owner, 'trips', id, 'meta', 'placeCapacity'))).data()?.count,
  ).toBe(1)
  expect((await getDocFromServer(revision)).data()?.revision).toBe(1)
})

it('已匯入列即使景點後來被編輯或刪除，重送不覆寫、不復活、不重加容量', async () => {
  const { id, uid, owner, complete } = privateTripFixture()
  await complete()
  const row = { batchId: crypto.randomUUID(), rowIndex: 0, placeId: crypto.randomUUID() }
  const value = placeValues({ ...draftPlace(), name: '原本匯入景點' })
  await saveImportedPlace(owner, id, uid, row, value)
  const target = doc(owner, 'trips', id, 'places', row.placeId)
  await updateDoc(target, { notes: '正式資料已有修改', updatedAt: serverTimestamp() })
  expect(await saveImportedPlace(owner, id, uid, row, value)).toBe('already-imported')
  const changed = await getDocFromServer(target)
  expect(changed.data()?.notes).toBe('正式資料已有修改')
  await removePlace(owner, id, decodePlace(changed.id, changed.data()!))
  expect(await saveImportedPlace(owner, id, uid, row, value)).toBe('already-imported')
  expect((await getDocFromServer(target)).exists()).toBe(false)
  expect(
    (await getDocFromServer(doc(owner, 'trips', id, 'meta', 'placeCapacity'))).data()?.count,
  ).toBe(0)
})

it('批次與單筆收藏競爭最後一格，共用真正的六十筆上限與配對版本', async () => {
  const { id, uid, owner, complete, revision } = privateTripFixture()
  await complete()
  const admin = asUser(undefined, true)
  const seed = writeBatch(admin)
  const value = placeValues({ ...draftPlace(), name: '容量測試景點' })
  for (let index = 0; index < 59; index++)
    seed.set(doc(admin, 'trips', id, 'places', `seed-${index}`), {
      ...encodePlace(value),
      createdBy: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      mustVisit: false,
    })
  seed.set(doc(admin, 'trips', id, 'meta', 'placeCapacity'), {
    count: 59,
    placeId: 'seed-58',
    delta: 1,
    updatedAt: serverTimestamp(),
  })
  const editorId = crypto.randomUUID()
  seed.set(doc(admin, 'trips', id, 'tripMembers', editorId), {
    uid: editorId,
    role: 'editor',
    status: 'active',
    displayName: '共同規劃者',
    photoUrl: '',
    joinedAt: serverTimestamp(),
  })
  await seed.commit()
  const results = await Promise.allSettled([
    savePlace(owner, id, uid, 'single', value),
    saveImportedPlace(
      asUser(editorId),
      id,
      editorId,
      { batchId: crypto.randomUUID(), rowIndex: 0, placeId: 'batch-a' },
      value,
    ),
    saveImportedPlace(
      asUser(uid),
      id,
      uid,
      { batchId: crypto.randomUUID(), rowIndex: 0, placeId: 'batch-b' },
      value,
    ),
  ])
  expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
  expect((await getDocsFromServer(collection(owner, 'trips', id, 'places'))).size).toBe(60)
  expect(
    (await getDocFromServer(doc(owner, 'trips', id, 'meta', 'placeCapacity'))).data()?.count,
  ).toBe(60)
  expect((await getDocFromServer(revision)).data()?.revision).toBe(1)
})

it('收據不得單獨偽造、改寫或刪除；匿名、檢視者與撤權帳號不可匯入或重送', async () => {
  const { id, uid, owner, member, complete } = privateTripFixture()
  await complete()
  const row = { batchId: crypto.randomUUID(), rowIndex: 0, placeId: crypto.randomUUID() }
  const value = placeValues({ ...draftPlace(), name: '權限驗收景點' })
  const receipt = doc(owner, 'trips', id, 'placeImportRows', `${row.batchId}_0`)
  const data = { ...row, actorId: uid, createdAt: serverTimestamp() }
  await expect(setDoc(receipt, data)).rejects.toMatchObject({ code: 'permission-denied' })
  await expect(saveImportedPlace(asUser(), id, uid, row, value)).rejects.toMatchObject({
    code: 'permission-denied',
  })
  await expect(
    saveImportedPlace(asUser(crypto.randomUUID()), id, uid, row, value),
  ).rejects.toMatchObject({ code: 'permission-denied' })
  await saveImportedPlace(owner, id, uid, row, value)
  await expect(updateDoc(receipt, { placeId: 'spoofed' })).rejects.toMatchObject({
    code: 'permission-denied',
  })
  await expect(writeBatch(owner).delete(receipt).commit()).rejects.toMatchObject({
    code: 'permission-denied',
  })
  const admin = asUser(undefined, true)
  const viewerId = crypto.randomUUID()
  await setDoc(doc(admin, 'trips', id, 'tripMembers', viewerId), {
    uid: viewerId,
    role: 'viewer',
    status: 'active',
    displayName: '只讀旅伴',
    photoUrl: '',
    joinedAt: serverTimestamp(),
  })
  await expect(
    saveImportedPlace(asUser(viewerId), id, viewerId, { ...row, rowIndex: 1 }, value),
  ).rejects.toMatchObject({ code: 'permission-denied' })
  await updateDoc(doc(admin, member.path), { status: 'removed' })
  await expect(saveImportedPlace(owner, id, uid, row, value)).rejects.toMatchObject({
    code: 'permission-denied',
  })
})

it('同批二十列可逐列保存，同列併發只建立一次，Rules 拒絕第二十一個位置', async () => {
  const { id, uid, owner, complete, revision } = privateTripFixture()
  await complete()
  const batchId = crypto.randomUUID()
  const value = placeValues({ ...draftPlace(), name: '二十筆容量驗收' })
  const first = { batchId, rowIndex: 0, placeId: 'row-0' }
  const competing = await Promise.all([
    saveImportedPlace(owner, id, uid, first, value),
    saveImportedPlace(asUser(uid), id, uid, first, value),
  ]).catch((cause) => {
    throw new Error('同列併發首次保存失敗', { cause })
  })
  expect(competing.sort()).toEqual(['already-imported', 'saved'])
  for (let rowIndex = 1; rowIndex < 20; rowIndex++)
    await saveImportedPlace(
      owner,
      id,
      uid,
      { batchId, rowIndex, placeId: `row-${rowIndex}` },
      value,
    )
  expect((await getDocsFromServer(collection(owner, 'trips', id, 'places'))).size).toBe(20)
  expect((await getDocFromServer(revision)).data()?.revision).toBe(20)
  const now = serverTimestamp()
  await expect(
    writeBatch(owner)
      .set(doc(owner, 'trips', id, 'places', 'row-20'), {
        ...encodePlace(value),
        createdBy: uid,
        createdAt: now,
        updatedAt: now,
        mustVisit: false,
      })
      .set(doc(owner, 'trips', id, 'meta', 'placeCapacity'), {
        count: 21,
        placeId: 'row-20',
        delta: 1,
        updatedAt: now,
      })
      .update(revision, {
        revision: 21,
        updatedAt: now,
        mutation: { kind: 'place', sourceId: 'row-20', operation: 'create' },
      })
      .set(doc(owner, 'trips', id, 'placeImportRows', `${batchId}_20`), {
        batchId,
        rowIndex: 20,
        placeId: 'row-20',
        actorId: uid,
        createdAt: now,
      })
      .commit(),
  ).rejects.toMatchObject({ code: 'permission-denied' })
  expect((await getDocFromServer(doc(owner, 'trips', id, 'places', 'row-20'))).exists()).toBe(
    false,
  )
  expect(
    (await getDocFromServer(doc(owner, 'trips', id, 'meta', 'placeCapacity'))).data()?.count,
  ).toBe(20)
})
