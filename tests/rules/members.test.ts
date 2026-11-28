import {
  collection,
  doc,
  getDocFromServer,
  getDocsFromServer,
  increment,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore'
import type { Firestore } from 'firebase/firestore'
import { describe, expect, it } from 'vitest'
import { asUser, privateTripFixture } from './trip-fixture'

async function teamFixture() {
  const trip = privateTripFixture()
  await trip.complete()
  const editorUid = crypto.randomUUID()
  const viewerUid = crypto.randomUUID()
  const admin = asUser(undefined, true)
  await Promise.all([
    setDoc(doc(admin, 'trips', trip.id, 'tripMembers', editorUid), {
      uid: editorUid,
      role: 'editor',
      status: 'active',
      displayName: '編輯旅伴',
      photoUrl: '',
      joinedAt: serverTimestamp(),
    }),
    setDoc(doc(admin, 'trips', trip.id, 'tripMembers', viewerUid), {
      uid: viewerUid,
      role: 'viewer',
      status: 'active',
      displayName: '檢視旅伴',
      photoUrl: '',
      joinedAt: serverTimestamp(),
    }),
  ])
  return { ...trip, editorUid, viewerUid }
}

function memberChange(
  db: Firestore,
  id: string,
  uid: string,
  operation: 'role' | 'remove' | 'leave',
  change: { role?: string; status?: string; displayName?: string },
) {
  const root = doc(db, 'trips', id)
  const member = doc(root, 'tripMembers', uid)
  const version = doc(root, 'meta', 'scheduleInputs')
  const now = serverTimestamp()
  return writeBatch(db)
    .update(member, { ...change, updatedAt: now })
    .update(version, {
      revision: increment(1),
      updatedAt: now,
      mutation: { kind: 'membership', sourceId: uid, operation },
    })
    .commit()
}

describe('旅程角色與封存', () => {
  it('擁有者可降權，受影響旅伴即時可按新角色讀取，成員不可自行升權', async () => {
    const { id, owner, revision, editorUid, viewerUid } = await teamFixture()
    const editor = asUser(editorUid)
    const viewer = asUser(viewerUid)
    const editorMember = doc(owner, 'trips', id, 'tripMembers', editorUid)
    const roster = query(
      collection(viewer, 'trips', id, 'tripMembers'),
      where('status', '==', 'active'),
    )

    expect((await getDocsFromServer(roster)).size).toBe(3)
    await expect(
      updateDoc(doc(viewer, 'trips', id), { name: '越權變更', updatedAt: serverTimestamp() }),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(
      memberChange(viewer, id, viewerUid, 'role', { role: 'editor' }),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(
      updateDoc(editorMember, { role: 'viewer', updatedAt: serverTimestamp() }),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(
      updateDoc(revision, {
        revision: increment(1),
        updatedAt: serverTimestamp(),
        mutation: { kind: 'membership', sourceId: editorUid, operation: 'role' },
      }),
    ).rejects.toMatchObject({ code: 'permission-denied' })

    await memberChange(owner, id, editorUid, 'role', { role: 'viewer' })
    expect(
      (await getDocFromServer(doc(editor, 'trips', id, 'tripMembers', editorUid))).data()?.role,
    ).toBe('viewer')
    expect((await getDocFromServer(revision)).data()?.revision).toBe(1)
    await expect(
      memberChange(owner, id, editorUid, 'role', { role: 'owner' }),
    ).rejects.toMatchObject({ code: 'permission-denied' })
  })

  it('退出與移除各自撤權，既有暱稱保留給有權旅伴', async () => {
    const { id, owner, revision, editorUid, viewerUid } = await teamFixture()
    const editor = asUser(editorUid)
    const viewer = asUser(viewerUid)
    await expect(
      memberChange(editor, id, viewerUid, 'leave', { status: 'left' }),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(
      memberChange(owner, id, editorUid, 'remove', {
        status: 'removed',
        displayName: '竄改暱稱',
      }),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    await memberChange(editor, id, editorUid, 'leave', { status: 'left' })
    await memberChange(owner, id, viewerUid, 'remove', { status: 'removed' })

    await expect(getDocFromServer(doc(editor, 'trips', id))).rejects.toMatchObject({
      code: 'permission-denied',
    })
    await expect(getDocFromServer(doc(viewer, 'trips', id))).rejects.toMatchObject({
      code: 'permission-denied',
    })
    expect(
      (await getDocFromServer(doc(owner, 'trips', id, 'tripMembers', editorUid))).data(),
    ).toMatchObject({ status: 'left', displayName: '編輯旅伴' })
    expect((await getDocFromServer(revision)).data()?.revision).toBe(2)
  })

  it('封存仍可讀，拒絕原擁有者編輯、發邀請、調角色或復原狀態', async () => {
    const { id, owner, trip, revision, viewerUid } = await teamFixture()
    const viewer = asUser(viewerUid)
    const now = serverTimestamp()
    const archive = { status: 'archived', archivedAt: now, updatedAt: now }
    await expect(updateDoc(trip, archive)).rejects.toMatchObject({ code: 'permission-denied' })
    await writeBatch(owner)
      .update(trip, archive)
      .update(revision, {
        revision: increment(1),
        updatedAt: now,
        mutation: { kind: 'trip-settings', sourceId: id, operation: 'archive' },
      })
      .commit()

    expect((await getDocFromServer(doc(viewer, 'trips', id))).data()?.status).toBe('archived')
    expect((await getDocFromServer(revision)).data()?.revision).toBe(1)
    await expect(
      updateDoc(trip, { name: '封存後竄改', updatedAt: serverTimestamp() }),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(
      setDoc(doc(owner, 'trips', id, 'invites', 'a'.repeat(48)), {
        role: 'viewer',
        state: 'available',
        createdAt: serverTimestamp(),
      }),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(
      memberChange(owner, id, viewerUid, 'role', { role: 'editor' }),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(
      updateDoc(trip, { status: 'active', updatedAt: serverTimestamp() }),
    ).rejects.toMatchObject({ code: 'permission-denied' })
  })
})
