import { createDemoTrip } from './demo-trip'
import type { DemoTrip } from './demo-trip'
import { decodeDemoTrip } from './demo-validation'

// 高雄版本使用獨立資料庫。台南版本保留供下載備份。
const databaseName = 'tripsync-fictional-demo-v3'
const storeName = 'demo'
export const practiceTripKey = 'practice-trip'

function readLegacyDemo(name: string): Promise<unknown> {
  return new Promise((resolve) => {
    const request = indexedDB.open(name)
    request.onupgradeneeded = () => request.transaction?.abort()
    request.onerror = request.onblocked = () => resolve(undefined)
    request.onsuccess = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(storeName)) {
        db.close()
        resolve(undefined)
        return
      }
      const transaction = db.transaction(storeName, 'readonly')
      const stored = transaction.objectStore(storeName).get('trip')
      transaction.oncomplete = () => {
        db.close()
        resolve(stored.result)
      }
      transaction.onabort = () => {
        db.close()
        resolve(undefined)
      }
    }
  })
}

export async function readTainanDemoBackups() {
  const versions = [2, 1]
  const snapshots = await Promise.all(
    versions.map(async (version) => ({
      version,
      trip: await readLegacyDemo(`tripsync-fictional-demo-v${version}`),
    })),
  )
  return snapshots.filter(({ trip }) => trip !== undefined)
}

export class DemoChangedError extends Error {
  constructor() {
    super('另一個分頁已更新示範。請重新讀取；目前的草稿尚未套用。')
  }
}

// 此資料庫僅存虛構示範，與私人帳號及未來自訂訪客旅程使用不同儲存空間。
export function transactDemo<T>(
  key: string,
  change: (stored: unknown, store: IDBObjectStore) => T,
): Promise<T> {
  return new Promise((resolve, reject) => {
    let opening: IDBOpenDBRequest
    try {
      opening = indexedDB.open(databaseName, 1)
    } catch {
      reject(new Error('此瀏覽器無法使用本機示範儲存空間，請確認儲存權限後重試。'))
      return
    }
    let abandoned = false
    opening.onupgradeneeded = () => opening.result.createObjectStore(storeName)
    opening.onerror = () => reject(new Error('此瀏覽器無法使用本機示範儲存空間。'))
    opening.onblocked = () => {
      abandoned = true
      reject(new Error('本機示範資料庫被其他分頁阻擋，請關閉舊分頁後重試。'))
    }
    opening.onsuccess = () => {
      const db = opening.result
      if (abandoned) {
        db.close()
        return
      }
      try {
        const transaction = db.transaction(storeName, 'readwrite')
        const store = transaction.objectStore(storeName)
        const request = store.get(key)
        let result: T
        let failure: unknown
        request.onsuccess = () => {
          try {
            result = change(request.result, store)
          } catch (error) {
            failure = error
            transaction.abort()
          }
        }
        transaction.oncomplete = () => {
          db.close()
          resolve(result)
        }
        transaction.onabort = transaction.onerror = () => {
          db.close()
          reject(failure ?? new Error('示範尚未儲存，請確認瀏覽器空間與權限後重試。'))
        }
      } catch {
        db.close()
        reject(new Error('本機示範儲存空間暫時無法開啟，請重試。'))
      }
    }
  })
}

function transact(change: (stored: DemoTrip | undefined) => DemoTrip, replace = false) {
  return transactDemo('trip', (stored, store) => {
    const trip = decodeDemoTrip(change(replace || stored === undefined ? undefined : decodeDemoTrip(stored)))
    store.put(trip, 'trip')
    if (replace) store.delete(practiceTripKey)
    return trip
  })
}

export function openDemoTrip() {
  return transact((stored) => stored ?? createDemoTrip())
}

export function saveDemoTrip(expectedRevision: number, value: DemoTrip) {
  return transact((stored) => {
    if (!stored || stored.revision !== expectedRevision || stored.instanceId !== value.instanceId)
      throw new DemoChangedError()
    if (value.kind !== 'fictional-demo' || value.schema !== 3)
      throw new Error('此儲存空間僅接受虛構示範。')
    return { ...value, revision: expectedRevision + 1 }
  })
}

export function resetDemoTrip() {
  return transact(() => createDemoTrip(), true)
}
