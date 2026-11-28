import { doc, getDocFromServer, runTransaction, serverTimestamp } from 'firebase/firestore'
import type { Firestore } from 'firebase/firestore'
import type { User } from 'firebase/auth'
import type { ProfileInput } from './profile'

export async function readProfile(db: Firestore, uid: string): Promise<ProfileInput | null> {
  const snapshot = await getDocFromServer(doc(db, 'profiles', uid))
  if (!snapshot.exists()) return null
  const { displayName, photoUrl } = snapshot.data()
  if (typeof displayName !== 'string' || typeof photoUrl !== 'string') {
    throw new Error('個人資料格式有誤。')
  }
  return { displayName, photoUrl }
}

export async function readMemberSummary(
  db: Firestore,
  user: Pick<User, 'uid' | 'email'>,
  fallbackName: string,
) {
  const profile = await readProfile(db, user.uid)
  const loginEmail = user.email?.toLowerCase()
  const sanitized = (text: string | undefined, fallback: string) =>
    !text || (loginEmail && text.toLowerCase().includes(loginEmail)) ? fallback : text

  return {
    displayName: sanitized(profile?.displayName, fallbackName),
    photoUrl: sanitized(profile?.photoUrl, ''),
  }
}

export async function saveProfile(db: Firestore, uid: string, profile: ProfileInput) {
  const reference = doc(db, 'profiles', uid)
  await runTransaction(db, async (transaction) => {
    const existing = await transaction.get(reference)
    const updatedAt = serverTimestamp()
    if (existing.exists()) {
      transaction.update(reference, { ...profile, updatedAt })
    } else {
      transaction.set(reference, { ...profile, createdAt: updatedAt, updatedAt })
    }
  })
}
