import { deleteApp, initializeApp } from 'firebase/app'
import type { FirebaseApp } from 'firebase/app'
import {
  collectionGroup,
  connectFirestoreEmulator,
  doc,
  getDocFromServer,
  getDocsFromServer,
  getFirestore,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore'
import { afterAll, describe, expect, it } from 'vitest'

const apps: FirebaseApp[] = []
const loginEmail = 'owner-private@example.test'

function asUser(uid?: string) {
  const endpoint = process.env.FIRESTORE_EMULATOR_HOST
  if (!endpoint) throw new Error('請透過 Firebase Emulator 執行規則測試。')
  const address = new URL('http://' + endpoint)
  const app = initializeApp({ projectId: 'demo-tripsync' }, crypto.randomUUID())
  apps.push(app)
  const db = getFirestore(app)
  connectFirestoreEmulator(db, address.hostname, Number(address.port), {
    mockUserToken: uid ? { sub: uid, email_verified: true, email: loginEmail } : undefined,
  })
  return db
}

afterAll(async () => {
  await Promise.all(apps.map((app) => deleteApp(app)))
})

function fixture() {
  const id = crypto.randomUUID()
  const uid = crypto.randomUUID()
  const owner = asUser(uid)
  const trip = doc(owner, 'trips', id)
  const member = doc(owner, 'trips', id, 'tripMembers', uid)
  const revision = doc(owner, 'trips', id, 'meta', 'scheduleInputs')
  const time = serverTimestamp()
  const tripData = {
    ownerId: uid,
    name: '週末去台南',
    destination: '台南',
    status: 'active',
    startDay: 20790,
    endDay: 20792,
    timeZone: 'Asia/Taipei',
    coverUrl: '',
    description: '',
    createdAt: time,
    updatedAt: time,
  }
  const ownerData = {
    uid,
    role: 'owner',
    status: 'active',
    displayName: '旅程擁有者',
    photoUrl: '',
    joinedAt: time,
  }
  const initialVersion = { revision: 0, updatedAt: time }
  const complete = () =>
    writeBatch(owner)
      .set(trip, tripData)
      .set(member, ownerData)
      .set(revision, initialVersion)
      .commit()
  return { id, uid, owner, trip, member, revision, tripData, ownerData, initialVersion, complete }
}

describe('私人旅程初始狀態', () => {
  it('擁有者可原子建立旅程、成員身分和排程輸入版本', async () => {
    const { trip, member, revision, complete, uid } = fixture()
    await complete()
    expect((await getDocFromServer(trip)).data()?.ownerId).toBe(uid)
    expect((await getDocFromServer(member)).data()).toMatchObject({ role: 'owner', uid })
    expect((await getDocFromServer(revision)).data()?.revision).toBe(0)
  })

  it('不能只建立旅程、成員或版本，或缺少配對文件', async () => {
    const { owner, trip, member, revision, tripData, ownerData, initialVersion } = fixture()
    await expect(setDoc(trip, tripData)).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(setDoc(member, ownerData)).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(setDoc(revision, initialVersion)).rejects.toMatchObject({
      code: 'permission-denied',
    })
    await expect(
      writeBatch(owner).set(trip, tripData).set(member, ownerData).commit(),
    ).rejects.toMatchObject({ code: 'permission-denied' })
  })

  it('原子建立也必須拒絕假 IANA 名稱及以登入 Email 作為公開暱稱', async () => {
    const { owner, trip, member, revision, tripData, ownerData, initialVersion } = fixture()
    await expect(
      writeBatch(owner)
        .set(trip, { ...tripData, timeZone: 'Asia/TripSync' })
        .set(member, ownerData)
        .set(revision, initialVersion)
        .commit(),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(
      writeBatch(owner)
        .set(trip, tripData)
        .set(member, { ...ownerData, displayName: loginEmail })
        .set(revision, initialVersion)
        .commit(),
    ).rejects.toMatchObject({ code: 'permission-denied' })
  })

  it('成員清單只能按本人及有效身分查詢', async () => {
    const { uid, owner, complete } = fixture()
    await complete()
    const group = collectionGroup(owner, 'tripMembers')
    const ownMemberships = await getDocsFromServer(
      query(group, where('uid', '==', uid), where('status', '==', 'active')),
    )
    expect(ownMemberships.size).toBe(1)
    await expect(getDocsFromServer(group)).rejects.toMatchObject({ code: 'permission-denied' })
  })

  it('拒絕非成員及匿名讀取，也不可移轉擁有者或把 Email 寫進摘要', async () => {
    const { id, uid, trip, member, complete } = fixture()
    await complete()

    const other = asUser(crypto.randomUUID())
    const anonymous = asUser()
    await expect(getDocFromServer(doc(other, 'trips', id))).rejects.toMatchObject({
      code: 'permission-denied',
    })
    await expect(getDocFromServer(doc(anonymous, 'trips', id))).rejects.toMatchObject({
      code: 'permission-denied',
    })
    await expect(
      getDocFromServer(doc(other, 'trips', id, 'tripMembers', uid)),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(
      updateDoc(trip, { ownerId: 'another-person', updatedAt: serverTimestamp() }),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(updateDoc(member, { email: 'member@example.test' })).rejects.toMatchObject({
      code: 'permission-denied',
    })
  })

  it('排程相關設定與版本加一必須互相配對，標題可單獨修正', async () => {
    const { id, owner, trip, revision, complete } = fixture()
    await complete()

    const timeZoneChange = { timeZone: 'Asia/Tokyo', updatedAt: serverTimestamp() }
    const bump = {
      revision: 1,
      updatedAt: serverTimestamp(),
      mutation: { kind: 'trip-settings', sourceId: id, operation: 'update' },
    }
    await expect(updateDoc(trip, timeZoneChange)).rejects.toMatchObject({
      code: 'permission-denied',
    })
    await expect(setDoc(revision, bump)).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(
      writeBatch(owner)
        .update(trip, timeZoneChange)
        .set(revision, { ...bump, revision: 2 })
        .commit(),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    await writeBatch(owner).update(trip, timeZoneChange).set(revision, bump).commit()
    await updateDoc(trip, { name: '已修正旅程名稱', updatedAt: serverTimestamp() })
    expect((await getDocFromServer(trip)).data()).toMatchObject({
      timeZone: 'Asia/Tokyo',
      name: '已修正旅程名稱',
    })
    expect((await getDocFromServer(revision)).data()?.revision).toBe(1)
  })
})
