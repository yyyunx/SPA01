import { expect, it } from 'vitest'
import {
  collection,
  doc,
  getDocFromServer,
  getDocsFromServer,
  setDoc,
  updateDoc,
  serverTimestamp,
} from 'firebase/firestore'
import { asUser } from './trip-fixture'
import { createGuestTrip } from '../../src/guest/guest-trip'
import { prepareGuestImport } from '../../src/guest/guest-import'
import {
  beginGuestImport,
  readGuestImport,
  stageNextGuestImport,
  finishGuestImport,
  listPendingGuestImports,
} from '../../src/guest/guest-import-store'
import { upsertGuestPlace } from '../../src/guest/guest-trip'
import { placeValues, draftPlace } from '../../src/places/PlaceEditor'
import { createTrip, getTrip, updateTrip } from '../../src/trips/trip-store'
import { encodePlace } from '../../src/places/place-store'

it('未完成不可發布或跳進度；全部內容後才原子發布單一擁有者旅程與完成對應', async () => {
  const uid = crypto.randomUUID()
  const db = asUser(uid)
  const user = { uid, email: 'owner-private@example.test' }
  const day = Date.UTC(2026, 11, 4) / 86400000
  const source = createGuestTrip({
    name: '正式完成的匯入',
    destination: '台南',
    startDay: day,
    endDay: day,
    timeZone: 'Asia/Taipei',
    coverUrl: '',
    description: '',
  })
  const begun = await beginGuestImport(db, user, prepareGuestImport(source))
  await expect(finishGuestImport(db, user, begun)).rejects.toThrow('尚未完整')
  await expect(
    updateDoc(doc(db, 'guestImports', begun.tripId), {
      nextDay: 1,
      updatedAt: serverTimestamp(),
    }),
  ).rejects.toMatchObject({ code: 'permission-denied' })
  await expect(createTrip(db, user, begun.tripId, source.settings)).rejects.toMatchObject({
    code: 'permission-denied',
  })
  const staged = await stageNextGuestImport(db, user, begun)
  await expect(
    updateDoc(doc(db, 'guestImports', begun.tripId), {
      status: 'complete',
      updatedAt: serverTimestamp(),
    }),
  ).rejects.toMatchObject({ code: 'permission-denied' })
  const complete = await finishGuestImport(db, user, staged)
  expect(complete.status).toBe('complete')
  const published = (await getTrip(db, begun.tripId))!
  await updateTrip(db, published, { ...source.settings, name: '私人旅程已續編' })
  expect((await finishGuestImport(db, user, staged)).tripId).toBe(begun.tripId)
  expect(await getTrip(db, begun.tripId)).toMatchObject({
    name: '私人旅程已續編',
    ownerId: uid,
    status: 'active',
  })
  expect(
    (await getDocFromServer(doc(db, 'trips', begun.tripId, 'tripMembers', uid))).data(),
  ).toMatchObject({ uid, role: 'owner', status: 'active' })
  expect((await readGuestImport(db, uid, source.localId))?.status).toBe('complete')
  await expect(getTrip(asUser(crypto.randomUUID()), begun.tripId)).rejects.toMatchObject({
    code: 'permission-denied',
  })
})

it('未完成清單分頁只回傳本人資料，其他帳號、匿名與全域列舉均被拒絕', async () => {
  const uid = crypto.randomUUID()
  const db = asUser(uid)
  const day = Date.UTC(2026, 11, 4) / 86400000
  for (let index = 0; index < 21; index++) {
    const source = createGuestTrip({
      name: `本人待完成 ${index}`,
      destination: '台南',
      startDay: day,
      endDay: day,
      timeZone: 'Asia/Taipei',
      coverUrl: '',
      description: '',
    })
    await beginGuestImport(db, { uid }, prepareGuestImport(source))
  }
  const first = await listPendingGuestImports(db, uid)
  expect(first.rows).toHaveLength(20)
  expect(first.hasMore).toBe(true)
  const next = await listPendingGuestImports(db, uid, first.cursor)
  expect(next.rows).toHaveLength(1)
  expect(next.hasMore).toBe(false)
  expect(new Set([...first.rows, ...next.rows].map(({ sourceId }) => sourceId)).size).toBe(21)
  await expect(listPendingGuestImports(asUser(crypto.randomUUID()), uid)).rejects.toMatchObject({
    code: 'permission-denied',
  })
  await expect(listPendingGuestImports(asUser(), uid)).rejects.toMatchObject({
    code: 'permission-denied',
  })
  await expect(getDocsFromServer(collection(db, 'guestImports'))).rejects.toMatchObject({
    code: 'permission-denied',
  })
}, 45000)

it('不能跳過成對寫入、改寫已保存的快照或篡改尚未發布的收藏', async () => {
  const uid = crypto.randomUUID()
  const db = asUser(uid)
  const day = Date.UTC(2026, 11, 4) / 86400000
  const value = placeValues(
    draftPlace({ name: '不能篡改的來源', location: { lat: 23, lng: 120 } }),
  )
  const source = upsertGuestPlace(
    createGuestTrip({
      name: '成對寫入守衛',
      destination: '台南',
      startDay: day,
      endDay: day,
      timeZone: 'Asia/Taipei',
      coverUrl: '',
      description: '',
    }),
    'museum',
    value,
  )
  const begun = await beginGuestImport(db, { uid }, prepareGuestImport(source))
  const record = doc(db, 'guestImports', begun.tripId)
  const place = doc(db, 'trips', begun.tripId, 'places', 'museum')
  await expect(
    updateDoc(record, { nextPlace: 1, updatedAt: serverTimestamp() }),
  ).rejects.toMatchObject({ code: 'permission-denied' })
  await expect(
    setDoc(place, {
      ...encodePlace(value),
      mustVisit: false,
      createdBy: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }),
  ).rejects.toMatchObject({ code: 'permission-denied' })
  const staged = await stageNextGuestImport(db, { uid }, begun)
  await expect(
    updateDoc(place, { notes: '不得直接改寫', updatedAt: serverTimestamp() }),
  ).rejects.toMatchObject({ code: 'permission-denied' })
  await expect(
    updateDoc(record, { snapshot: '{}', updatedAt: serverTimestamp() }),
  ).rejects.toMatchObject({ code: 'permission-denied' })
  expect((await readGuestImport(db, uid, source.localId))?.nextPlace).toBe(staged.nextPlace)
})

it('另一個真實授權身分不能沿用先前帳號的匯入參數寫入或發布', async () => {
  const uid = crypto.randomUUID()
  const db = asUser(uid)
  const other = asUser(crypto.randomUUID())
  const day = Date.UTC(2026, 11, 4) / 86400000
  const source = createGuestTrip({
    name: '帳號歸屬守衛',
    destination: '台南',
    startDay: day,
    endDay: day,
    timeZone: 'Asia/Taipei',
    coverUrl: '',
    description: '',
  })
  const original = structuredClone(source)
  const plan = prepareGuestImport(source)
  const begun = await beginGuestImport(db, { uid }, plan)
  await expect(beginGuestImport(other, { uid }, plan)).rejects.toMatchObject({
    code: 'permission-denied',
  })
  await expect(stageNextGuestImport(other, { uid }, begun)).rejects.toMatchObject({
    code: 'permission-denied',
  })
  await expect(
    finishGuestImport(other, { uid, email: 'owner-private@example.test' }, begun),
  ).rejects.toMatchObject({ code: 'permission-denied' })
  expect((await readGuestImport(db, uid, source.localId))?.status).toBe('pending')
  expect(source).toEqual(original)
})

it('兩個視窗併發保留同一匯入，完整六十收藏與七日日程符合規則配額且只發布一次', async () => {
  const uid = crypto.randomUUID()
  const db = asUser(uid)
  const peer = asUser(uid)
  const user = { uid, email: 'owner-private@example.test' }
  const day = Date.UTC(2026, 11, 4) / 86400000
  let source = createGuestTrip({
    name: '虛構壓力測試樣本',
    destination: '台南',
    startDay: day,
    endDay: day + 6,
    timeZone: 'Asia/Taipei',
    coverUrl: '',
    description: '僅供 Emulator 驗收',
  })
  const location = { lat: 23, lng: 120 }
  for (let index = 0; index < 60; index++)
    source = upsertGuestPlace(
      source,
      `place-${index}`,
      placeValues(draftPlace({ name: `測試收藏 ${index}`, location })),
    )
  source.days = source.days.map((entry, index) => ({
    ...entry,
    revision: 1,
    draft: {
      ...entry.draft,
      items: [
        {
          id: `fixed-${index}`,
          name: `測試集合 ${index}`,
          kind: 'fixed',
          placeId: null,
          location,
          start: 600,
          minutes: 30,
          opening: null,
        },
      ],
    },
  }))
  const plan = prepareGuestImport(source)
  const [first, second] = await Promise.all([
    beginGuestImport(db, user, plan),
    beginGuestImport(peer, user, plan),
  ])
  expect(second.tripId).toBe(first.tripId)
  const [saved, simultaneous] = await Promise.all([
    stageNextGuestImport(db, user, first),
    stageNextGuestImport(peer, user, second),
  ])
  expect(saved.nextPlace).toBe(1)
  expect(simultaneous.nextPlace).toBe(1)
  let state = saved
  while (state.nextPlace < plan.places.length || state.nextDay < plan.days.length) {
    state = await stageNextGuestImport(db, user, state)
  }
  expect(state.nextPlace).toBe(60)
  expect(state.nextDay).toBe(7)
  const [completed, retried] = await Promise.all([
    finishGuestImport(db, user, state),
    finishGuestImport(peer, user, state),
  ])
  expect(completed.tripId).toBe(retried.tripId)
  expect(completed.status).toBe('complete')
  expect(
    (await getDocFromServer(doc(db, 'trips', first.tripId, 'meta', 'placeCapacity'))).data()
      ?.count,
  ).toBe(60)
  expect(
    (await getDocFromServer(doc(db, 'trips', first.tripId, 'days', String(day + 6)))).data()
      ?.order,
  ).toEqual(['fixed-6'])
}, 90000)

it('已登入擁有者可保留唯一匯入對應並恢復，同時不發布空旅程且其他帳號不可讀取暫存', async () => {
  const uid = crypto.randomUUID()
  const db = asUser(uid)
  const day = Date.UTC(2026, 11, 4) / 86400000
  const source = createGuestTrip({
    name: '匯入暫存驗收',
    destination: '台南',
    startDay: day,
    endDay: day,
    timeZone: 'Asia/Taipei',
    coverUrl: '',
    description: '',
  })
  const plan = prepareGuestImport(source)
  const user = { uid, email: 'owner-private@example.test' }
  const first = await beginGuestImport(db, user, plan)
  const resumed = await beginGuestImport(db, user, plan)
  expect(resumed.tripId).toBe(first.tripId)
  expect(resumed.status).toBe('pending')
  expect(resumed.nextPlace).toBe(0)
  expect(resumed.nextDay).toBe(0)
  expect((await readGuestImport(db, uid, plan.sourceId))?.tripId).toBe(first.tripId)
  await expect(getDocFromServer(doc(db, 'trips', first.tripId))).rejects.toMatchObject({
    code: 'permission-denied',
  })
  await expect(
    getDocFromServer(doc(asUser(crypto.randomUUID()), 'guestImports', first.tripId)),
  ).rejects.toMatchObject({ code: 'permission-denied' })
  expect(source.places).toEqual([])
})

it('景點暫存與進度成對寫入，同一步重送不重複新增，未完成資料只允許建立者讀取', async () => {
  const uid = crypto.randomUUID()
  const db = asUser(uid)
  const day = Date.UTC(2026, 11, 4) / 86400000
  const source = upsertGuestPlace(
    createGuestTrip({
      name: '有景點的匯入',
      destination: '台南',
      startDay: day,
      endDay: day,
      timeZone: 'Asia/Taipei',
      coverUrl: '',
      description: '',
    }),
    'museum',
    placeValues(draftPlace({ name: '自己的展館', location: { lat: 23, lng: 120 } })),
  )
  const begun = await beginGuestImport(db, { uid }, prepareGuestImport(source))
  const staged = await stageNextGuestImport(db, { uid }, begun)
  expect(staged.nextPlace).toBe(1)
  expect(staged.nextDay).toBe(0)
  const repeated = await stageNextGuestImport(db, { uid }, begun)
  expect(repeated.nextPlace).toBe(1)
  expect(repeated.nextDay).toBe(0)
  expect(
    (await getDocFromServer(doc(db, 'trips', begun.tripId, 'places', 'museum'))).data(),
  ).toMatchObject({ name: '自己的展館', createdBy: uid, mustVisit: false })
  await expect(
    getDocFromServer(doc(asUser(crypto.randomUUID()), 'trips', begun.tripId, 'places', 'museum')),
  ).rejects.toMatchObject({ code: 'permission-denied' })
  await expect(getDocFromServer(doc(db, 'trips', begun.tripId))).rejects.toMatchObject({
    code: 'permission-denied',
  })
})

it('日程暫存保留已完成項目、固定時刻與救援錨點，日進度亦可重送恢復', async () => {
  const uid = crypto.randomUUID()
  const db = asUser(uid)
  const day = Date.UTC(2026, 11, 4) / 86400000
  const location = { lat: 23, lng: 120 }
  const source = createGuestTrip({
    name: '日程匯入',
    destination: '台南',
    startDay: day,
    endDay: day,
    timeZone: 'Asia/Taipei',
    coverUrl: '',
    description: '',
  })
  source.days[0] = {
    day,
    revision: 1,
    draft: {
      ...source.days[0].draft,
      items: [
        {
          id: 'done',
          name: '已完成集合',
          kind: 'fixed',
          placeId: null,
          location,
          start: 540,
          minutes: 30,
          opening: null,
          completed: true,
        },
        {
          id: 'reserved',
          name: '午餐預約',
          kind: 'fixed',
          placeId: null,
          location,
          start: 720,
          minutes: 30,
          opening: null,
        },
      ],
      resume: { afterId: 'done', at: 600, point: { name: '救援錨點', location }, previous: [] },
    },
  }
  const begun = await beginGuestImport(db, { uid }, prepareGuestImport(source))
  const staged = await stageNextGuestImport(db, { uid }, begun)
  expect(staged.nextDay).toBe(1)
  expect((await stageNextGuestImport(db, { uid }, begun)).nextDay).toBe(1)
  const saved = (
    await getDocFromServer(doc(db, 'trips', begun.tripId, 'days', String(day)))
  ).data()
  expect(saved).toMatchObject({
    order: ['done', 'reserved'],
    completed: { done: { start: 540 } },
    fixed: { reserved: { start: 720 } },
    config: { resume: { afterId: 'done', at: 600 } },
  })
  await expect(
    getDocFromServer(
      doc(asUser(crypto.randomUUID()), 'trips', begun.tripId, 'days', String(day)),
    ),
  ).rejects.toMatchObject({ code: 'permission-denied' })
})
