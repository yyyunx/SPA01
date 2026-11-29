import { doc, getDocFromServer, serverTimestamp, setDoc } from 'firebase/firestore'
import { describe, expect, it } from 'vitest'
import type { PlaceValues } from '../../src/places/place'
import { decodePlace, savePlace } from '../../src/places/place-store'
import { readPlaceVotes, setOwnVote } from '../../src/places/vote-store'
import { decodeSavedDay, newDay, saveDay } from '../../src/scheduling/day-store'
import { applyMove, previewMove } from '../../src/scheduling/move-store'
import {
  createSmartDraft,
  publishSmartDraft,
  readSmartScheduleInputs,
} from '../../src/scheduling/smart-schedule-store'
import { changeMember } from '../../src/trips/member-store'
import { asUser, privateTripFixture } from './trip-fixture'

const place: PlaceValues = {
  name: '文學展館',
  category: 'culture',
  location: null,
  sourceUrl: '',
  notes: '',
  stayMinutes: 40,
  hours: { mon: null, tue: null, wed: null, thu: null, fri: null, sat: null, sun: null },
}

describe('智慧草稿使用已持久化的輸入版本', () => {
  it('編輯者可用現任旅伴逐票計算公平性，檢視者只可讀共用票數', async () => {
    const { id, uid, owner, tripData, complete } = privateTripFixture()
    await complete()
    const day = tripData.startDay
    const zone = 'Asia/Taipei'
    const editorUid = crypto.randomUUID()
    const viewerUid = crypto.randomUUID()
    const admin = asUser(undefined, true)
    await Promise.all(
      (
        [
          [editorUid, 'editor'],
          [viewerUid, 'viewer'],
        ] as const
      ).map(([uid, role]) =>
        setDoc(doc(admin, 'trips', id, 'tripMembers', uid), {
          uid,
          role,
          status: 'active',
          displayName: '驗收旅伴',
          photoUrl: '',
          joinedAt: serverTimestamp(),
        }),
      ),
    )
    const editor = asUser(editorUid)
    const viewer = asUser(viewerUid)
    await savePlace(owner, id, uid, 'museum', place)
    await setOwnVote(owner, id, { placeId: 'museum', voterId: uid, voted: true })
    await setOwnVote(editor, id, { placeId: 'museum', voterId: editorUid, voted: true })
    const inputs = await readSmartScheduleInputs(editor, id, day, zone)
    expect(inputs.validVotes).toEqual(
      expect.arrayContaining([
        { placeId: 'museum', voterId: uid },
        { placeId: 'museum', voterId: editorUid },
      ]),
    )
    expect(
      createSmartDraft(inputs, undefined, { viewerId: editorUid }).preferences,
    ).toMatchObject({
      minimum: 1,
      average: 1,
      own: 1,
      totalVotes: 2,
    })
    await expect(readSmartScheduleInputs(viewer, id, day, zone)).rejects.toMatchObject({
      code: 'permission-denied',
    })
    await expect(readPlaceVotes(viewer, id, ['museum'])).rejects.toMatchObject({
      code: 'permission-denied',
    })
    expect(
      (await getDocFromServer(doc(viewer, 'trips', id, 'voteCounts', 'museum'))).data()?.count,
    ).toBe(2)
    await changeMember(owner, id, editorUid, { operation: 'remove' })
    const latest = await readSmartScheduleInputs(owner, id, day, zone)
    expect(latest.validVotes).toEqual([{ placeId: 'museum', voterId: uid }])
    expect(createSmartDraft(latest, undefined, { viewerId: uid }).preferences?.totalVotes).toBe(1)
  }, 30000)

  it('旅伴改票後舊草稿不會寫入日程，使用現版才可套用', async () => {
    const { id, uid, owner, tripData, complete } = privateTripFixture()
    await complete()
    const day = tripData.startDay
    await savePlace(owner, id, uid, 'museum', place)
    const preview = await readSmartScheduleInputs(owner, id, day, 'Asia/Taipei')
    const stale = createSmartDraft(preview)
    expect(stale.result.evaluation.rows[0]).toMatchObject({
      name: place.name,
      starts: 540,
      ends: 580,
    })

    await setOwnVote(asUser(uid), id, { voterId: uid, placeId: 'museum', voted: true })
    await expect(publishSmartDraft(owner, id, stale)).rejects.toThrow('排程輸入有新版')
    const dayRef = doc(owner, 'trips', id, 'days', String(day))
    expect((await getDocFromServer(dayRef)).exists()).toBe(false)

    const updated = createSmartDraft(await readSmartScheduleInputs(owner, id, day, 'Asia/Taipei'))
    expect(updated.result.insertions[0].score).toBe(15)
    await publishSmartDraft(owner, id, updated)
    expect((await getDocFromServer(dayRef)).data()).toMatchObject({
      revision: 1,
      order: [updated.result.draft.items[0].id],
    })
  }, 25000)

  it('共用日程被更新時，輸入版本相同也不得覆蓋較新的當日安排', async () => {
    const { id, uid, owner, tripData, complete } = privateTripFixture()
    await complete()
    const day = tripData.startDay
    await savePlace(owner, id, uid, 'museum', place)
    const proposal = createSmartDraft(
      await readSmartScheduleInputs(owner, id, day, 'Asia/Taipei'),
    )
    await saveDay(asUser(uid), id, day, 'Asia/Taipei', 0, { ...newDay(), end: 1020 })
    await expect(publishSmartDraft(owner, id, proposal)).rejects.toThrow('旅伴已更新這天的行程')
    const dayRef = doc(owner, 'trips', id, 'days', String(day))
    expect((await getDocFromServer(dayRef)).data()).toMatchObject({
      revision: 1,
      order: [],
      config: { end: 1020 },
    })
  }, 20000)

  it('收藏地點已移動時，智慧草稿不沿用舊座標的交通覆寫', async () => {
    const { id, uid, owner, tripData, complete } = privateTripFixture()
    await complete()
    const day = tripData.startDay
    const location = { lat: 23, lng: 120 }
    const initial = { ...place, location }
    await savePlace(owner, id, uid, 'museum', initial)
    const draft = newDay()
    draft.items = [
      {
        id: 'fixed',
        kind: 'fixed',
        placeId: null,
        name: '集合',
        start: 540,
        minutes: 30,
        opening: null,
        location,
      },
      {
        id: 'visit',
        kind: 'visit',
        placeId: 'museum',
        name: place.name,
        start: null,
        minutes: 40,
        opening: null,
        location,
      },
    ]
    draft.overrides = [{ from: 'fixed', to: 'visit', minutes: 2 }]
    await saveDay(owner, id, day, 'Asia/Taipei', 0, draft)
    const before = await getDocFromServer(doc(owner, 'trips', id, 'places', 'museum'))
    await savePlace(
      owner,
      id,
      uid,
      'museum',
      { ...initial, location: { ...location, lat: 23.005 } },
      decodePlace('museum', before.data()!),
    )
    const proposal = createSmartDraft(
      await readSmartScheduleInputs(owner, id, day, 'Asia/Taipei'),
    )
    expect(proposal.result.evaluation.rows[1]).toMatchObject({
      itemId: 'visit',
      transit: { source: 'estimate', minutes: 14 },
    })
  }, 25000)

  it('智慧景點移到另一天後，重新安排同一收藏會取得不同項目 ID', async () => {
    const { id, uid, owner, tripData, complete } = privateTripFixture()
    await complete()
    const day = tripData.startDay
    const zone = 'Asia/Taipei'
    await savePlace(owner, id, uid, 'museum', place)
    const first = createSmartDraft(await readSmartScheduleInputs(owner, id, day, zone))
    await publishSmartDraft(owner, id, first)
    const originalId = first.result.draft.items[0].id
    const firstRef = doc(owner, 'trips', id, 'days', String(day))
    const stored = decodeSavedDay((await getDocFromServer(firstRef)).data()!, String(day))
    await applyMove(
      owner,
      id,
      await previewMove(owner, id, stored, day + 1, undefined, originalId, zone),
    )
    const repeated = createSmartDraft(await readSmartScheduleInputs(owner, id, day, zone))
    expect(repeated.result.draft.items[0].id).not.toBe(originalId)
    await publishSmartDraft(owner, id, repeated)
    expect((await getDocFromServer(firstRef)).data()?.order).toEqual([
      repeated.result.draft.items[0].id,
    ])
    expect(
      (await getDocFromServer(doc(owner, 'trips', id, 'days', String(day + 1)))).data()?.order,
    ).toEqual([originalId])
  }, 25000)
})
