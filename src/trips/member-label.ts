export function memberLabel(tripId: string, uid: string, displayName = '旅伴') {
  // 旅程限定的顯示碼，跨帳務快照一致。授權及寫入仍使用原始 UID。
  let hash = 0xcbf29ce484222325n
  for (const byte of new TextEncoder().encode(JSON.stringify([tripId, uid]))) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n)
  }
  return `${displayName} · ${hash.toString(36).toUpperCase().padStart(13, '0')}`
}
