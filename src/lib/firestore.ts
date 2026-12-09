import { connectFirestoreEmulator, getFirestore, initializeFirestore } from 'firebase/firestore'
import type { Firestore } from 'firebase/firestore'
import { getFirebaseServices } from './firebase'

let database: Firestore | undefined

export function getTripFirestore(): Firestore {
  if (!database) {
    const { app, emulated } = getFirebaseServices()
    // 跨瀏覽器驗收可指定本機模擬器的長輪詢傳輸，避免串流被測試環境緩衝。
    const service =
      emulated && import.meta.env.VITE_FIREBASE_EMULATOR_LONG_POLLING === 'true'
        ? initializeFirestore(app, { experimentalForceLongPolling: true })
        : getFirestore(app)
    if (emulated) connectFirestoreEmulator(service, '127.0.0.1', 8080)
    database = service
  }
  return database
}
