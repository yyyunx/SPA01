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
import { readPlaceVotes } from '../../src/places/vote-store'
import { changeMember } from '../../src/trips/member-store'
import { asUser, privateTripFixture } from './trip-fixture'

const placeId = 'first-place'

async function openTrip() {
  const trip = privateTripFixture()
  await trip.complete()
  const projectAdmin = asUser(undefined, true)
  const root = doc(projectAdmin, 'trips', trip.id)
  const editor = crypto.randomUUID()
  const viewer = crypto.randomUUID()
  await Promise.all([
    setDoc(doc(root, 'tripMembers', editor), {
      uid: editor,
      role: 'editor',
      status: 'active',
      displayName: '規劃者',
      photoUrl: '',
      joinedAt: serverTimestamp(),
    }),
    setDoc(doc(root, 'tripMembers', viewer), {
      uid: viewer,
      role: 'viewer',
      status: 'active',
      displayName: '旅伴',
      photoUrl: '',
      joinedAt: serverTimestamp(),
    }),
    setDoc(doc(root, 'places', placeId), { name: '美術館', mustVisit: false }),
  ])
  return { ...trip, editor, viewer }
}

function castVote(
  db: Firestore,
  tripId: string,
  voter: string,
  active: boolean,
  count: number,
  revisionStep = 1,
) {
  const root = doc(db, 'trips', tripId)
  const voteId = placeId + '~' + voter
  const reference = doc(root, 'votes', voteId)
  const now = serverTimestamp()
  const batch = writeBatch(db)
  if (active) batch.set(reference, { placeId, voterId: voter, createdAt: now })
  else batch.delete(reference)
  batch.set(doc(root, 'voteCounts', placeId), { count, updatedAt: now })
  batch.update(doc(root, 'meta', 'scheduleInputs'), {
    revision: increment(revisionStep),
    updatedAt: now,
    mutation: { kind: 'vote', sourceId: voteId, operation: active ? 'cast' : 'withdraw' },
  })
  return batch.commit()
}

describe('私人旅程投票', () => {
  it('同帳號雙視窗只留下單票，檢視者只可讀共用數字，撤票同步減一', async () => {
    const { id, owner, revision, editor, viewer } = await openTrip()
    const editorDb = asUser(editor)
    const viewerDb = asUser(viewer)
    const editorVoteId = placeId + '~' + editor
    await expect(
      setDoc(doc(editorDb, 'trips', id, 'votes', editorVoteId), {
        placeId,
        voterId: editor,
        createdAt: serverTimestamp(),
      }),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(
      updateDoc(doc(editorDb, 'trips', id, 'meta', 'scheduleInputs'), {
        revision: increment(1),
        updatedAt: serverTimestamp(),
        mutation: { kind: 'vote', sourceId: editorVoteId, operation: 'cast' },
      }),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(castVote(editorDb, id, editor, true, 1, 2)).rejects.toMatchObject({
      code: 'permission-denied',
    })
    const results = await Promise.allSettled([
      castVote(editorDb, id, editor, true, 1),
      castVote(asUser(editor), id, editor, true, 1),
    ])
    expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1)
    expect((await getDocsFromServer(collection(owner, 'trips', id, 'votes'))).size).toBe(1)
    expect(await readPlaceVotes(owner, id, [placeId, placeId])).toEqual([
      { placeId, voterId: editor },
    ])
    expect(await readPlaceVotes(owner, id, ['another-place'])).toEqual([])
    const sharedCount = doc(viewerDb, 'trips', id, 'voteCounts', placeId)
    expect((await getDocFromServer(sharedCount)).data()?.count).toBe(1)
    await expect(
      getDocsFromServer(collection(viewerDb, 'trips', id, 'votes')),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(
      getDocFromServer(doc(viewerDb, 'trips', id, 'votes', placeId + '~' + editor)),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(
      getDocFromServer(doc(viewerDb, 'trips', id, 'meta', 'scheduleInputs')),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(castVote(viewerDb, id, viewer, true, 2)).rejects.toMatchObject({
      code: 'permission-denied',
    })
    await expect(castVote(editorDb, id, viewer, true, 2)).rejects.toMatchObject({
      code: 'permission-denied',
    })
    await expect(
      setDoc(doc(editorDb, 'trips', id, 'voteCounts', placeId), {
        count: 43,
        updatedAt: serverTimestamp(),
      }),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    await castVote(editorDb, id, editor, false, 0)
    expect((await getDocFromServer(sharedCount)).data()?.count).toBe(0)
    expect((await getDocFromServer(revision)).data()?.revision).toBe(2)
    await changeMember(owner, id, editor, { operation: 'role', role: 'viewer' })
    await expect(
      getDocsFromServer(collection(editorDb, 'trips', id, 'votes')),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(castVote(editorDb, id, editor, true, 1)).rejects.toMatchObject({
      code: 'permission-denied',
    })
    expect(
      (await getDocFromServer(doc(editorDb, 'trips', id, 'voteCounts', placeId))).data()?.count,
    ).toBe(0)
  })

  it('必去只限擁有者且必須增加排程版本，與共用投票各自更新', async () => {
    const { id, uid, owner, revision, editor } = await openTrip()
    function flag(db: Firestore) {
      const root = doc(db, 'trips', id)
      const now = serverTimestamp()
      return writeBatch(db)
        .update(doc(root, 'places', placeId), { mustVisit: true, updatedAt: now })
        .update(doc(root, 'meta', 'scheduleInputs'), {
          revision: increment(1),
          updatedAt: now,
          mutation: { kind: 'place', sourceId: placeId, operation: 'must-visit' },
        })
        .commit()
    }
    await castVote(owner, id, uid, true, 1)
    await expect(
      updateDoc(doc(owner, 'trips', id, 'places', placeId), {
        mustVisit: true,
        updatedAt: serverTimestamp(),
      }),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(flag(asUser(editor))).rejects.toMatchObject({ code: 'permission-denied' })
    await flag(owner)
    expect(
      (await getDocFromServer(doc(owner, 'trips', id, 'places', placeId))).data()?.mustVisit,
    ).toBe(true)
    expect(
      (await getDocFromServer(doc(owner, 'trips', id, 'voteCounts', placeId))).data()?.count,
    ).toBe(1)
    expect((await getDocFromServer(revision)).data()?.revision).toBe(2)
  })
})
