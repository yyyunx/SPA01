import { deleteApp, initializeApp } from 'firebase/app'
import type { FirebaseApp } from 'firebase/app'
import {
  connectFirestoreEmulator,
  doc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore'
import { afterAll, describe, expect, it } from 'vitest'

const apps: FirebaseApp[] = []

function session(
  uid?: string,
  verified = false,
  provider: 'password' | 'anonymous' = 'password',
) {
  const endpoint = process.env.FIRESTORE_EMULATOR_HOST
  if (!endpoint) throw new Error('請透過 Firebase Emulator 執行規則測試。')

  const address = new URL('http://' + endpoint)
  const app = initializeApp({ projectId: 'demo-tripsync' }, crypto.randomUUID())
  apps.push(app)
  const db = getFirestore(app)
  connectFirestoreEmulator(db, address.hostname, Number(address.port), {
    mockUserToken: uid
      ? {
          sub: uid,
          email_verified: verified,
          firebase: { identities: {}, sign_in_provider: provider },
        }
      : undefined,
  })
  return db
}

function profile() {
  return {
    displayName: '示範旅伴',
    photoUrl: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }
}

afterAll(async () => {
  await Promise.all(apps.map((app) => deleteApp(app)))
})

describe('私人個人資料', () => {
  it('本人可以建立與讀取暱稱，其他身分不可讀寫', async () => {
    const uid = crypto.randomUUID()
    const own = doc(session(uid), 'profiles', uid)
    const other = doc(session(crypto.randomUUID()), 'profiles', uid)
    const anonymous = doc(session(), 'profiles', uid)

    await setDoc(own, profile())
    await expect(getDocFromServer(own)).resolves.toMatchObject({ id: uid })
    await updateDoc(own, { displayName: '更新暱稱', updatedAt: serverTimestamp() })
    expect((await getDocFromServer(own)).data()?.displayName).toBe('更新暱稱')
    await expect(getDocFromServer(other)).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(
      updateDoc(other, { displayName: '他人變更', updatedAt: serverTimestamp() }),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(getDocFromServer(anonymous)).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(
      updateDoc(anonymous, { displayName: '匿名變更', updatedAt: serverTimestamp() }),
    ).rejects.toMatchObject({ code: 'permission-denied' })
  })

  it('即使是本人也不能把 Email 寫進個人資料文件', async () => {
    const uid = crypto.randomUUID()
    const own = doc(session(uid), 'profiles', uid)
    await expect(
      setDoc(own, { ...profile(), email: 'fictional@example.test' }),
    ).rejects.toMatchObject({ code: 'permission-denied' })
  })

  it('不要求 Email 驗證，但仍拒絕非 HTTPS 頭像與其他 UID', async () => {
    const uid = crypto.randomUUID()
    await expect(
      setDoc(doc(session(uid, false), 'profiles', uid), profile()),
    ).resolves.toBeUndefined()
    await expect(
      getDocFromServer(doc(session(crypto.randomUUID(), false), 'profiles', uid)),
    ).rejects.toMatchObject({ code: 'permission-denied' })
    await expect(
      setDoc(doc(session(uid), 'profiles', uid), {
        ...profile(),
        photoUrl: 'http://example.test/a',
      }),
    ).rejects.toMatchObject({ code: 'permission-denied' })
  })

  it('未登入者無法建立任一私人個人資料', async () => {
    const anonymous = doc(session(), 'profiles', crypto.randomUUID())
    await expect(setDoc(anonymous, profile())).rejects.toMatchObject({
      code: 'permission-denied',
    })
  })

  it('Firebase 匿名帳號即使有 UID 仍不能建立私人資料', async () => {
    const uid = crypto.randomUUID()
    await expect(
      setDoc(doc(session(uid, false, 'anonymous'), 'profiles', uid), profile()),
    ).rejects.toMatchObject({ code: 'permission-denied' })
  })
})
