import { createDemoTrip } from './demo-trip'
import type { DemoTrip } from './demo-trip'
import { decodeDemoTrip } from './demo-validation'

// 新版獨立保存，原兩日示範 v1 資料庫保留，不刪除既有操作。
const databaseName = 'tripsync-fictional-demo-v2'
const storeName = 'demo'

export class DemoChangedError extends Error {
  constructor() {
    super('另一個分頁已更新示範。請重新讀取；目前的草稿尚未套用。')
  }
}

// 此資料庫僅存虛構示範，與私人帳號及未來自訂訪客旅程使用不同儲存空間。
function transact(
  change: (stored: DemoTrip | undefined) => DemoTrip,
  replace = false,
): Promise<DemoTrip> {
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
        const request = store.get('trip')
        let result: DemoTrip
        let failure: unknown
        request.onsuccess = () => {
          try {
            const stored =
              replace || request.result === undefined ? undefined : decodeDemoTrip(request.result)
            result = decodeDemoTrip(change(stored))
            store.put(result, 'trip')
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

export function openDemoTrip() {
  return transact((stored) => stored ?? createDemoTrip())
}

export function saveDemoTrip(expectedRevision: number, value: DemoTrip) {
  return transact((stored) => {
    if (!stored || stored.revision !== expectedRevision || stored.instanceId !== value.instanceId)
      throw new DemoChangedError()
    if (value.kind !== 'fictional-demo' || value.schema !== 2)
      throw new Error('此儲存空間僅接受虛構示範。')
    return { ...value, revision: expectedRevision + 1 }
  })
}

export function resetDemoTrip() {
  return transact(() => createDemoTrip(), true)
}
