import { FirebaseError } from 'firebase/app'

const messages: Record<string, string> = {
  'auth/invalid-credential': 'Email 或密碼有誤，請檢查後再試。',
  'auth/wrong-password': 'Email 或密碼有誤，請檢查後再試。',
  'auth/user-not-found': 'Email 或密碼有誤，請檢查後再試。',
  'auth/invalid-email': '請輸入有效的 Email。',
  'auth/email-already-in-use': '這個 Email 已有帳號，請登入或重設密碼。',
  'auth/weak-password': '密碼至少需要 6 個字元。',
  'auth/network-request-failed': '無法連上登入服務，請檢查網路後重試。',
  'auth/popup-closed-by-user': 'Google 登入視窗已關閉，可重新開啟。',
  'auth/cancelled-popup-request': '請先完成已開啟的 Google 登入視窗。',
  'auth/popup-blocked': '瀏覽器阻擋了登入視窗，請允許彈出視窗後重試。',
  'auth/too-many-requests': '操作次數過多，請稍後再試。',
  'auth/account-exists-with-different-credential': '請用原先的方式登入這個帳號。',
  'auth/unauthorized-domain': '這個網址尚未獲准使用登入服務。',
  'auth/operation-not-allowed': '這種登入方式目前無法使用。',
}

export function authErrorMessage(error: unknown) {
  return error instanceof FirebaseError && messages[error.code]
    ? messages[error.code]
    : '操作未完成，請稍後重試。'
}

export function isMissingAccount(error: unknown) {
  return error instanceof FirebaseError && error.code === 'auth/user-not-found'
}
