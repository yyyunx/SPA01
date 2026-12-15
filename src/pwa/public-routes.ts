// 登入、邀請、私人旅程與匯入一律需要連線。
export function isAvailableOffline(pathname: string) {
  return pathname === '/' || /^\/(?:demo|guest)\/?$/iu.test(pathname) ||
    /^\/guest\/places\/[a-z0-9_-]{1,128}\/edit\/?$/iu.test(pathname)
}
