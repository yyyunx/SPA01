const prefix = 'tripsync-place-import-v1:'

export function importKey(uid: string, tripId: string) {
  return prefix + uid + ':' + tripId
}

// 只保留目前帳號的批次預覽，不動訪客草稿與示範資料。
export function clearOtherImports(uid?: string) {
  try {
    for (let index = sessionStorage.length - 1; index >= 0; index--) {
      const key = sessionStorage.key(index)
      if (key?.startsWith(prefix) && (!uid || !key.startsWith(importKey(uid, ''))))
        sessionStorage.removeItem(key)
    }
  } catch {
    // 瀏覽器禁止分頁儲存時，仍須完成登出。
  }
}
