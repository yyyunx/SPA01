export interface ProfileInput {
  displayName: string
  photoUrl: string
}

type ProfileValidation =
  { ok: true; profile: ProfileInput } | { ok: false; field: keyof ProfileInput; message: string }

export function validateProfile(displayName: string, photoUrl: string): ProfileValidation {
  const name = displayName.trim()
  if (!name || [...name].length > 48 || /\p{Cc}/u.test(name)) {
    return { ok: false, field: 'displayName', message: '請輸入 1 至 48 字的暱稱。' }
  }

  const url = photoUrl.trim()
  if (!url) return { ok: true, profile: { displayName: name, photoUrl: '' } }

  if (!isSecureImageUrl(url)) {
    return { ok: false, field: 'photoUrl', message: '請輸入完整的 HTTPS 頭像網址。' }
  }
  return { ok: true, profile: { displayName: name, photoUrl: url } }
}
import { isSecureImageUrl } from '../lib/secure-image'
