import { deleteApp, initializeApp } from 'firebase/app'
import type { FirebaseApp } from 'firebase/app'
import {
  connectFirestoreEmulator,
  doc,
  getFirestore,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore'
import { afterAll } from 'vitest'

const apps: FirebaseApp[] = []
export const loginEmail = 'owner-private@example.test'

export function asUser(uid?: string, administrator = false) {
  const endpoint = process.env.FIRESTORE_EMULATOR_HOST
  if (!endpoint) throw new Error('請透過 Firebase Emulator 執行規則測試。')
  const address = new URL('http://' + endpoint)
  const app = initializeApp({ projectId: 'demo-tripsync' }, crypto.randomUUID())
  apps.push(app)
  const db = getFirestore(app)
  connectFirestoreEmulator(db, address.hostname, Number(address.port), {
    mockUserToken: administrator
      ? 'owner'
      : uid
        ? { sub: uid, email_verified: false, email: loginEmail }
        : undefined,
  })
  return db
}

afterAll(async () => {
  await Promise.all(apps.map((app) => deleteApp(app)))
})

export function privateTripFixture() {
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
