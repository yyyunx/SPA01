import {
  collection,
  doc,
  getDocFromServer,
  getDocsFromServer,
  increment,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore'
import type { Firestore } from 'firebase/firestore'
import { describe, expect, it } from 'vitest'
import { asUser, privateTripFixture } from './trip-fixture'

const token = 'a'.repeat(48)
const available = { role: 'viewer', state: 'available', createdAt: serverTimestamp() }

async function invitedTrip() {
  const trip = privateTripFixture()
  await trip.complete()
  const invite = doc(trip.owner, 'trips', trip.id, 'invites', token)
  await setDoc(invite, available)
  return { ...trip, invite }
}

function redeemBatch(db: Firestore, id: string, uid: string, role = 'viewer') {
  const root = doc(db, 'trips', id)
  const invite = doc(root, 'invites', token)
  const member = doc(root, 'tripMembers', uid)
  const evidence = doc(root, 'joinEvidence', uid)
  const epoch = doc(root, 'meta', 'scheduleInputs')
  const now = serverTimestamp()
  const memberData = {
    uid,
    role,
    status: 'active',
    displayName: '受邀旅伴',
    photoUrl: '',
    joinedAt: now,
  }
  const used = { state: 'used', resolvedAt: now }
  const bump = {
    revision: increment(1),
    updatedAt: now,
    mutation: { kind: 'membership', sourceId: uid, operation: 'join' },
  }
  const commit = () =>
    writeBatch(db)
      .update(invite, used)
      .set(member, memberData)
      .set(evidence, { token, joinedAt: now })
      .update(epoch, bump)
      .commit()
  return { invite, member, evidence, epoch, memberData, used, bump, commit }
}

describe('一次性邀請', () => {
  it('摘要只對登入的有效連結持有人開放，限制欄位及內容，撤銷後收回', async () => {
    const { id, owner, tripData, ownerData, complete } = privateTripFixture()
    await complete()
    const invite = doc(owner, 'trips', id, 'invites', token)
    const preview = doc(owner, 'trips', id, 'invitePreviews', token)
    const { name, destination, startDay, endDay } = tripData
    const summary = { name, destination, startDay, endDay, inviterName: ownerData.displayName }
    await expect(setDoc(preview, summary)).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(
      writeBatch(owner)
        .set(invite, available)
        .set(preview, { ...summary, email: 'private@example.test' })
        .commit(),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(
      writeBatch(owner)
        .set(invite, available)
        .set(preview, { ...summary, name: '錯誤旅程' })
        .commit(),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    await writeBatch(owner).set(invite, available).set(preview, summary).commit()
    const guest = asUser(crypto.randomUUID())
    const guestPreview = doc(guest, 'trips', id, 'invitePreviews', token)
    expect((await getDocFromServer(guestPreview)).data()).toEqual(summary)
    for (const reference of [
      doc(asUser(), 'trips', id, 'invitePreviews', token),
      doc(guest, 'trips', id, 'invitePreviews', 'b'.repeat(48)),
      doc(guest, 'trips', id),
    ]) {
      await expect(getDocFromServer(reference)).rejects.toMatchObject({
        code: 'permission-denied',
      })
    }
    await expect(
      getDocsFromServer(collection(guest, 'trips', id, 'invitePreviews')),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(updateDoc(preview, { name: '不同旅程' })).rejects.toMatchObject({
      code: 'permission-denied',
    })
    await updateDoc(invite, { state: 'revoked', resolvedAt: serverTimestamp() })
    await expect(getDocFromServer(guestPreview)).rejects.toMatchObject({
      code: 'permission-denied',
    })
  })

  it('擁有者可發出邀請，登入持有人只可精確讀取，匿名及掃列被拒', async () => {
    const { id, owner, invite } = await invitedTrip()
    const guest = asUser(crypto.randomUUID())
    const anonymous = asUser()
    expect((await getDocFromServer(doc(guest, 'trips', id, 'invites', token))).data()?.role).toBe(
      'viewer',
    )
    await expect(
      getDocsFromServer(collection(guest, 'trips', id, 'invites')),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(
      getDocFromServer(doc(anonymous, 'trips', id, 'invites', token)),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(
      setDoc(doc(owner, 'trips', id, 'invites', 'b'.repeat(48)), { ...available, role: 'owner' }),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(updateDoc(invite, { role: 'editor' })).rejects.toMatchObject({
      code: 'permission-denied',
    })
  })

  it('兩個帳號同時兌換，只有一筆成員成立而且輸入版本只加一', async () => {
    const { id, owner, revision, invite } = await invitedTrip()
    const guests = [crypto.randomUUID(), crypto.randomUUID()]
    const attempts = await Promise.allSettled(
      guests.map((uid) => redeemBatch(asUser(uid), id, uid).commit()),
    )
    expect(attempts.filter((attempt) => attempt.status === 'fulfilled')).toHaveLength(1)
    for (const [index, uid] of guests.entries()) {
      const membership = await getDocFromServer(doc(owner, 'trips', id, 'tripMembers', uid))
      expect(membership.exists()).toBe(attempts[index].status === 'fulfilled')
      if (membership.exists())
        expect(membership.data()).toMatchObject({ uid, role: 'viewer', status: 'active' })
      await expect(
        getDocFromServer(doc(owner, 'trips', id, 'joinEvidence', uid)),
      ).rejects.toMatchObject({ code: 'permission-denied' })
    }
    expect((await getDocFromServer(revision)).data()?.revision).toBe(1)
    expect((await getDocFromServer(invite)).data()?.state).toBe('used')
  })

  it('拒絕只消耗邀請、只建立成員、略過版本或變造邀請角色', async () => {
    const { id, invite } = await invitedTrip()
    const uid = crypto.randomUUID()
    const guest = asUser(uid)
    const attempt = redeemBatch(guest, id, uid)
    await expect(updateDoc(attempt.invite, attempt.used)).rejects.toMatchObject({
      code: 'permission-denied',
    })
    await expect(setDoc(attempt.member, attempt.memberData)).rejects.toMatchObject({
      code: 'permission-denied',
    })
    await expect(
      writeBatch(guest)
        .update(attempt.invite, attempt.used)
        .set(attempt.member, attempt.memberData)
        .set(attempt.evidence, { token, joinedAt: serverTimestamp() })
        .commit(),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(redeemBatch(guest, id, uid, 'editor').commit()).rejects.toMatchObject({
      code: 'permission-denied',
    })
    expect((await getDocFromServer(invite)).data()?.state).toBe('available')
  })

  it('已撤銷或超過七天的邀請都不能兌換', async () => {
    const revoked = await invitedTrip()
    await updateDoc(revoked.invite, { state: 'revoked', resolvedAt: serverTimestamp() })
    const uid = crypto.randomUUID()
    const guest = asUser(uid)
    await expect(redeemBatch(guest, revoked.id, uid).commit()).rejects.toMatchObject({
      code: 'permission-denied',
    })

    const expired = privateTripFixture()
    await expired.complete()
    const admin = asUser(undefined, true)
    await setDoc(doc(admin, 'trips', expired.id, 'invites', token), {
      ...available,
      createdAt: Timestamp.fromMillis(Date.now() - 8 * 24 * 60 * 60 * 1000),
    })
    await expect(redeemBatch(guest, expired.id, uid).commit()).rejects.toMatchObject({
      code: 'permission-denied',
    })
  })
})
