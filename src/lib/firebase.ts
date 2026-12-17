import { clearOtherImports } from '../places/import-session'
import { initializeApp } from 'firebase/app'
import {
  browserLocalPersistence,
  browserSessionPersistence,
  connectAuthEmulator,
  indexedDBLocalPersistence,
  initializeAuth,
  onAuthStateChanged,
} from 'firebase/auth'

function initializeServices() {
  const emulated = import.meta.env.DEV && import.meta.env.VITE_USE_FIREBASE_EMULATORS === 'true'
  const options = emulated
    ? { apiKey: 'demo', authDomain: 'demo-tripsync.firebaseapp.com', projectId: 'demo-tripsync' }
    : {
        apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
        authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
        projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
        appId: import.meta.env.VITE_FIREBASE_APP_ID,
      }
  if (Object.values(options).some((value) => !value)) {
    throw new Error('登入服務尚未完成設定，請稍後再試。')
  }

  const app = initializeApp(options)
  // 保留既有登入工作階段，Email／密碼流程無需初始化第三方登入的 iframe。
  const auth = initializeAuth(app, {
    persistence: [indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence],
  })
  if (emulated) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
  }
  onAuthStateChanged(auth, (user) => clearOtherImports(user?.uid))
  return { app, auth, emulated }
}

let services: ReturnType<typeof initializeServices> | undefined

export function getFirebaseServices() {
  services ??= initializeServices()
  return services
}
