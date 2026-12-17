import { FirebaseError } from 'firebase/app'

const messages: Record<string, string> = {
  'auth/invalid-credential': 'Email 或密碼有誤，請檢查後再試。',
  'auth/wrong-password': 'Email 或密碼有誤，請檢查後再試。',
  'auth/user-not-found': 'Email 或密碼有誤，請檢查後再試。',
  'auth/invalid-email': '請輸入有效的 Email。',
  'auth/email-already-in-use': '這個 Email 已有帳號，請登入或重設密碼。',
  'auth/weak-password': '密碼至少需要 6 個字元。',
  'auth/network-request-failed': '無法連上登入服務，請檢查網路後重試。',
  'auth/too-many-requests': '操作次數過多，請稍後再試。',
  'auth/unauthorized-domain': '這個網址尚未獲准使用登入服務。',
  'auth/operation-not-allowed': '這種登入方式目前無法使用。',
  'auth/popup-blocked': '瀏覽器擋下了 Google 登入視窗。請允許此網站開啟彈出式視窗後再試一次。',
  'auth/popup-closed-by-user': '已關閉 Google 登入視窗。你可以重新選擇帳號。',
  'auth/cancelled-popup-request': 'Google 登入已取消，請再試一次。',
  'auth/account-exists-with-different-credential': '此信箱已使用其他方式註冊，請用原本的方式登入。',
  'auth/operation-not-supported-in-this-environment': '請使用 Chrome 或 Safari 開啟 TripSync，再試一次。',
}

export function authErrorMessage(error: unknown) {
  return error instanceof FirebaseError && messages[error.code]
    ? messages[error.code]
    : '操作未完成，請稍後重試。'
}

export function isMissingAccount(error: unknown) {
  return error instanceof FirebaseError && error.code === 'auth/user-not-found'
}
