import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore'
import type { Firestore } from 'firebase/firestore'
import { getFirebaseServices } from './firebase'

let database: Firestore | undefined

export function getTripFirestore(): Firestore {
  if (!database) {
    const { app, emulated } = getFirebaseServices()
    const service = getFirestore(app)
    if (emulated) connectFirestoreEmulator(service, '127.0.0.1', 8080)
    database = service
  }
  return database
}
