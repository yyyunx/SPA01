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

function session(uid?: string, verified = true) {
  const endpoint = process.env.FIRESTORE_EMULATOR_HOST
  if (!endpoint) throw new Error('請透過 Firebase Emulator 執行規則測試。')

  const address = new URL('http://' + endpoint)
  const app = initializeApp({ projectId: 'demo-tripsync' }, crypto.randomUUID())
  apps.push(app)
  const db = getFirestore(app)
  connectFirestoreEmulator(db, address.hostname, Number(address.port), {
    mockUserToken: uid ? { sub: uid, email_verified: verified } : undefined,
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

  it('未驗證的帳號及非 HTTPS 頭像不能建立個人資料', async () => {
    const uid = crypto.randomUUID()
    await expect(
      setDoc(doc(session(uid, false), 'profiles', uid), profile()),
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
})
