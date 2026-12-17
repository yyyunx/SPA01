import {
  doc,
  getDocFromServer,
  setDoc,
  serverTimestamp,
  writeBatch,
  updateDoc,
  deleteDoc,
} from 'firebase/firestore'
import { describe, expect, it } from 'vitest'
import { decodeSavedDay, newDay, saveDay } from '../../src/scheduling/day-store'
import {
  persistRescuePreview,
  applyRescue,
  readRescueHistory,
} from '../../src/scheduling/rescue-store'
import { decodePlace, savePlace } from '../../src/places/place-store'
import { setOwnVote } from '../../src/places/vote-store'
import { changeMember } from '../../src/trips/member-store'
import {
  createSmartDraft,
  readSmartScheduleInputs,
} from '../../src/scheduling/smart-schedule-store'
import { asUser, privateTripFixture } from './trip-fixture'

async function fixture() {
  const trip = privateTripFixture()
  await trip.complete()
  const day = trip.tripData.startDay
  const location = { lat: 23, lng: 120 }
  await savePlace(trip.owner, trip.id, trip.uid, 'park', {
    name: '公園',
    location,
    category: 'nature',
    notes: '',
    sourceUrl: '',
    stayMinutes: 30,
    hours: { mon: null, tue: null, wed: null, thu: null, fri: null, sat: null, sun: null },
  })
  await saveDay(trip.owner, trip.id, day, 'Asia/Taipei', 0, {
    ...newDay(),
    items: [
      {
        id: 'park-visit',
        placeId: 'park',
        name: '公園',
        kind: 'visit',
        location,
        start: 600,
        minutes: 30,
        opening: null,
      },
      {
        id: 'fixed',
        placeId: null,
        name: '已訂活動',
        kind: 'fixed',
        location,
        start: 720,
        minutes: 30,
        opening: null,
      },
    ],
  })
  const context = { day, timeZone: 'Asia/Taipei', now: 540, location }
  const event = { kind: 'rain' as const, itemIds: ['park-visit'], until: 660 }
  const preview = () => persistRescuePreview(trip.owner, trip.id, trip.uid, event, context)
  const record = doc(trip.owner, 'trips', trip.id, 'days', String(day))
  return { ...trip, day, context, event, preview, record }
}

describe('持久草稿與救援原子套用', () => {
  it.each([null, { lat: 23, lng: 120 }])(
    '原出發地座標 %j 時保留已過路段的人工交通時間，預覽能真正套用',
    async (originLocation) => {
      const { owner, id, uid, day, record, context } = await fixture()
      const original = decodeSavedDay((await getDocFromServer(record)).data()!, String(day)).draft
      await saveDay(owner, id, day, 'Asia/Taipei', 1, {
        ...original,
        origin: { name: '原出發地', location: originLocation },
        overrides: [{ from: 'origin', to: 'park-visit', minutes: 60 }],
      })
      const operation = await persistRescuePreview(
        owner,
        id,
        uid,
        { kind: 'early-finish', finishedAt: 615 },
        { ...context, now: 620, activeItemId: 'park-visit' },
      )
      expect(operation.result.canApply).toBe(true)
      await applyRescue(owner, id, uid, day, operation.id)
      const result = (await getDocFromServer(record)).data()!
      expect(result.config.overrides).toContainEqual({
        from: 'origin',
        to: 'park-visit',
        minutes: 60,
      })
      expect(result.visits['park-visit'].start).toBe(600)
    },
    30000,
  )

  it('已授權的編輯請求也不得偽造救援座標、當前時間或事件時間', async () => {
    const { owner, id, uid, day, preview } = await fixture()
    await preview()
    const ref = doc(owner, 'trips', id, 'rescueDrafts', uid, 'days', String(day))
    for (const patch of [
      { 'context.location': { lat: 91, lng: 120 } },
      { 'context.location': { lat: 23, lng: -181 } },
      { 'context.now': -1 },
      { 'event.until': 1441 },
      { 'event.until': 540 },
    ]) {
      await expect(updateDoc(ref, { ...patch, createdAt: serverTimestamp() }))
        .rejects.toMatchObject({ code: 'permission-denied' })
    }
    await updateDoc(ref, { 'event.until': 700, createdAt: serverTimestamp() })
  })

  it('提前結束後可再次救援，保留兩次錨點及已過的原始時刻', async () => {
    const { owner, id, uid, day, record, context } = await fixture()
    await savePlace(owner, id, uid, 'new', {
      name: '室內展館',
      category: 'culture',
      location: { lat: 23, lng: 120 },
      stayMinutes: 30,
      sourceUrl: '',
      notes: '',
      hours: { mon: null, tue: null, wed: null, thu: null, fri: null, sat: null, sun: null },
    })
    const first = await persistRescuePreview(
      owner,
      id,
      uid,
      { kind: 'early-finish', finishedAt: 605 },
      { ...context, now: 610, activeItemId: 'park-visit' },
    )
    const next = first.result.plan.draft.items.find(({ placeId }) => placeId === 'new')!
    expect(first.result.plan.evaluation.rows.find(({ id }) => id === next.id)?.starts).toBe(605)
    await applyRescue(owner, id, uid, day, first.id)
    const inputs = await readSmartScheduleInputs(owner, id, day, 'Asia/Taipei')
    const smart = createSmartDraft(
      inputs,
      new Set(inputs.candidates.map(({ item }) => item.id)),
      { viewerId: uid },
    ).result
    expect(smart.canApply).toBe(true)
    expect(smart.draft.items.find(({ id }) => id === 'park-visit')?.start).toBe(600)
    const second = await persistRescuePreview(
      owner,
      id,
      uid,
      { kind: 'delay', availableAt: 660 },
      { ...context, now: 610, activeItemId: next.id },
    )
    await applyRescue(owner, id, uid, day, second.id)
    const current = (await getDocFromServer(record)).data()!
    expect(current.revision).toBe(3)
    expect(current.visits['park-visit'].start).toBe(600)
    expect(current.visits[next.id].start).toBe(605)
    expect(current.fixed.fixed.start).toBe(720)
  }, 30000)

  it('同筆交易不能藉兩份救援草稿把新項目複製到不同日期', async () => {
    const { owner, id, uid, day, record, context, preview } = await fixture()
    const admin = asUser(undefined, true)
    await updateDoc(doc(admin, 'trips', id), { endDay: day + 1 })
    const raw = (await getDocFromServer(record)).data()!
    await setDoc(doc(admin, 'trips', id, 'days', String(day + 1)), {
      ...raw,
      day: day + 1,
      visits: {},
      fixed: {},
      completed: {},
      order: [],
    })
    await savePlace(owner, id, uid, 'new', {
      name: '室內展館',
      category: 'culture',
      location: { lat: 23, lng: 120 },
      stayMinutes: 30,
      sourceUrl: '',
      notes: '',
      hours: { mon: null, tue: null, wed: null, thu: null, fri: null, sat: null, sun: null },
    })
    await preview()
    await persistRescuePreview(
      owner,
      id,
      uid,
      { kind: 'delay', availableAt: 540 },
      { ...context, day: day + 1 },
    )
    const first = (
      await getDocFromServer(doc(owner, 'trips', id, 'rescueDrafts', uid, 'days', String(day)))
    ).data()!
    const secondRef = doc(owner, 'trips', id, 'rescueDrafts', uid, 'days', String(day + 1))
    const second = (await getDocFromServer(secondRef)).data()!
    const [sharedId, visit] = Object.entries(first.target.visits).find(
      ([key]) => !first.baseOrder.includes(key),
    )!
    const target = { ...second.target, visits: { [sharedId]: visit }, order: [sharedId] }
    await updateDoc(secondRef, { target, createdAt: serverTimestamp() })
    const changed = (await getDocFromServer(secondRef)).data()!
    const batch = writeBatch(owner)
    batch.set(doc(owner, 'trips', id, 'meta', 'dayAdditions'), {
      day,
      updatedAt: serverTimestamp(),
    })
    for (const draft of [first, changed]) {
      batch.set(doc(owner, 'trips', id, 'days', String(draft.day)), {
        ...draft.target,
        updatedAt: serverTimestamp(),
        rescue: { id: draft.id, authorId: uid },
      })
      batch.set(doc(owner, 'trips', id, 'rescueHistory', draft.id), {
        ...draft,
        appliedAt: serverTimestamp(),
      })
    }
    await expect(batch.commit()).rejects.toMatchObject({ code: 'permission-denied' })
  }, 30000)

  it('已完成前綴原樣保留，並以救援錨點套用其後行程', async () => {
    const { owner, id, uid, day, record, context } = await fixture()
    const raw = (await getDocFromServer(record)).data()!
    const completed = { ...raw.visits['park-visit'] }
    const admin = asUser(undefined, true)
    await updateDoc(doc(admin, 'trips', id, 'days', String(day)), {
      completed: { 'park-visit': completed },
      visits: {},
    })
    const operation = await persistRescuePreview(
      owner,
      id,
      uid,
      { kind: 'delay', availableAt: 660 },
      { ...context, now: 640 },
    )
    await applyRescue(owner, id, uid, day, operation.id)
    const after = (await getDocFromServer(record)).data()!
    expect(after.completed).toEqual({ 'park-visit': completed })
    expect(after.config.resume).toMatchObject({ afterId: 'park-visit', at: 660 })
    expect(after.fixed).toEqual(raw.fixed)
  }, 30000)

  it('Rules 拒絕單邊、竄改結果、竄改固定活動及版本標籤', async () => {
    const { owner, id, uid, day, preview, record } = await fixture()
    const operation = await preview()
    const draftRef = doc(owner, 'trips', id, 'rescueDrafts', uid, 'days', String(day))
    const historyRef = doc(owner, 'trips', id, 'rescueHistory', operation.id)
    const draft = (await getDocFromServer(draftRef)).data()!
    const dayAfter = {
      ...draft.target,
      updatedAt: serverTimestamp(),
      rescue: { id: operation.id, authorId: uid },
    }
    const history = { ...draft, appliedAt: serverTimestamp() }
    await expect(setDoc(record, dayAfter)).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(setDoc(historyRef, history)).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(
      writeBatch(owner)
        .set(record, { ...dayAfter, visits: {} })
        .set(historyRef, history)
        .commit(),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(
      updateDoc(draftRef, { 'target.fixed': {}, createdAt: serverTimestamp() }),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(
      updateDoc(draftRef, {
        scheduleRevision: draft.scheduleRevision + 1,
        createdAt: serverTimestamp(),
      }),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    expect((await getDocFromServer(record)).data()?.revision).toBe(1)
    expect((await getDocFromServer(historyRef)).exists()).toBe(false)
    await applyRescue(owner, id, uid, day, operation.id)
  }, 30000)

  it('七天文件皆存在且救援新增一站時仍在 Rules 讀取上限內', async () => {
    const { owner, id, uid, day, preview, record } = await fixture()
    const admin = asUser(undefined, true)
    await updateDoc(doc(admin, 'trips', id), { endDay: day + 6 })
    const template = (await getDocFromServer(record)).data()!
    const batch = writeBatch(admin)
    for (let offset = 1; offset < 7; offset++)
      batch.set(doc(admin, 'trips', id, 'days', String(day + offset)), {
        ...template,
        day: day + offset,
        visits: {},
        fixed: {},
        completed: {},
        order: [],
      })
    await batch.commit()
    await savePlace(owner, id, uid, 'new', {
      name: '室內展館',
      category: 'culture',
      location: { lat: 23, lng: 120 },
      stayMinutes: 30,
      sourceUrl: '',
      notes: '',
      hours: { mon: null, tue: null, wed: null, thu: null, fri: null, sat: null, sun: null },
    })
    const operation = await preview()
    expect(operation.result.plan.draft.items.some(({ placeId }) => placeId === 'new')).toBe(true)
    await applyRescue(owner, id, uid, day, operation.id)
    expect((await getDocFromServer(record)).data()?.revision).toBe(2)
  }, 30000)

  it('私人草稿先綁定真實版本，採用與歷史一起增加版本，重送不重複', async () => {
    const { owner, id, uid, day, preview, record } = await fixture()
    const operation = await preview()
    expect((await getDocFromServer(record)).data()?.revision).toBe(1)
    await applyRescue(owner, id, uid, day, operation.id)
    await applyRescue(owner, id, uid, day, operation.id)
    const current = (await getDocFromServer(record)).data()!
    expect(current.revision).toBe(2)
    expect(current.fixed.fixed).toMatchObject({ name: '已訂活動', start: 720 })
    expect(current.rescue.id).toBe(operation.id)
    const history = await getDocFromServer(doc(owner, 'trips', id, 'rescueHistory', operation.id))
    expect(history.data()).toMatchObject({
      authorId: uid,
      day,
      dayRevision: 1,
      scheduleRevision: 1,
    })
  }, 30000)

  it.each(['vote', 'place'])(
    '排程來源 %s 改變而日版本相同時，舊的持久草稿不能採用',
    async (source) => {
      const { owner, id, uid, day, preview, record } = await fixture()
      const operation = await preview()
      if (source === 'vote')
        await setOwnVote(owner, id, { placeId: 'park', voterId: uid, voted: true })
      else {
        const previous = decodePlace(
          'park',
          (await getDocFromServer(doc(owner, 'trips', id, 'places', 'park'))).data()!,
        )
        await savePlace(owner, id, uid, 'park', { ...previous, stayMinutes: 45 }, previous)
      }
      await expect(applyRescue(owner, id, uid, day, operation.id)).rejects.toThrow(
        '排程輸入有新版',
      )
      expect((await getDocFromServer(record)).data()?.revision).toBe(1)
      expect(
        (await getDocFromServer(doc(owner, 'trips', id, 'rescueHistory', operation.id))).exists(),
      ).toBe(false)
    },
    30000,
  )

  it('歷史對成員可讀但不可覆寫，私人草稿及匿名存取仍受限制', async () => {
    const { owner, id, uid, day, preview } = await fixture()
    const operation = await preview()
    await applyRescue(owner, id, uid, day, operation.id)
    const viewerId = crypto.randomUUID()
    await setDoc(doc(asUser(undefined, true), 'trips', id, 'tripMembers', viewerId), {
      uid: viewerId,
      role: 'viewer',
      status: 'active',
      displayName: '檢視旅伴',
      photoUrl: '',
      joinedAt: serverTimestamp(),
    })
    expect(await readRescueHistory(asUser(viewerId), id)).toHaveLength(1)
    await expect(
      getDocFromServer(
        doc(asUser(viewerId), 'trips', id, 'rescueDrafts', uid, 'days', String(day)),
      ),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    const history = doc(owner, 'trips', id, 'rescueHistory', operation.id)
    await expect(updateDoc(history, { cost: 0.99 })).rejects.toMatchObject({
      code: 'permission-denied',
    })
    await expect(deleteDoc(history)).rejects.toMatchObject({ code: 'permission-denied' })
    for (const reader of [asUser(), asUser(crypto.randomUUID())])
      await expect(readRescueHistory(reader, id)).rejects.toMatchObject({
        code: 'permission-denied',
      })
  }, 30000)

  it('編輯者草稿僅本人可讀，角色撤回後拒絕套用', async () => {
    const { owner, id, day, context, event, record } = await fixture()
    const editorId = crypto.randomUUID()
    const admin = asUser(undefined, true)
    await setDoc(doc(admin, 'trips', id, 'tripMembers', editorId), {
      uid: editorId,
      role: 'editor',
      status: 'active',
      displayName: '編輯旅伴',
      photoUrl: '',
      joinedAt: serverTimestamp(),
    })
    const editor = asUser(editorId)
    const operation = await persistRescuePreview(editor, id, editorId, event, context)
    const draftRef = doc(owner, 'trips', id, 'rescueDrafts', editorId, 'days', String(day))
    await expect(getDocFromServer(draftRef)).rejects.toMatchObject({ code: 'permission-denied' })
    await changeMember(owner, id, editorId, { operation: 'role', role: 'viewer' })
    await expect(applyRescue(editor, id, editorId, day, operation.id)).rejects.toBeDefined()
    expect((await getDocFromServer(record)).data()?.revision).toBe(1)
  }, 30000)
})
