import { onAuthStateChanged } from 'firebase/auth'
import { connectFirestoreEmulator, getFirestore, initializeFirestore, terminate } from 'firebase/firestore'
import type { Firestore } from 'firebase/firestore'
import { getFirebaseServices } from './firebase'

let database: Firestore | undefined

export function getTripFirestore(): Firestore {
  if (!database) {
    const { app, auth, emulated } = getFirebaseServices()
    // 跨瀏覽器驗收可指定本機模擬器的長輪詢傳輸，避免串流被測試環境緩衝。
    const service =
      emulated && import.meta.env.VITE_FIREBASE_EMULATOR_LONG_POLLING === 'true'
        ? initializeFirestore(app, { experimentalForceLongPolling: true })
        : getFirestore(app)
    if (emulated) connectFirestoreEmulator(service, '127.0.0.1', 8080)
    database = service
    // 私人文件只放在記憶體。身分改變即釋放這一份連線與快取。
    const uid = auth.currentUser?.uid
    const stop = onAuthStateChanged(auth, (user) => {
      if (user?.uid === uid) return
      stop()
      database = undefined
      void terminate(service)
    })
  }
  return database
}
