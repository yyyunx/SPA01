import { describe, expect, it } from 'vitest'
import { validateProfile } from '../../src/account/profile'

describe('個人資料表單', () => {
  it('儲存正規化的暱稱與選填頭像', () => {
    expect(validateProfile('  青青旅伴  ', ' https://example.test/avatar.png ')).toEqual({
      ok: true,
      profile: { displayName: '青青旅伴', photoUrl: 'https://example.test/avatar.png' },
    })
    expect(validateProfile('青青旅伴', '')).toEqual({
      ok: true,
      profile: { displayName: '青青旅伴', photoUrl: '' },
    })
  })

  it('暱稱不能空白、含控制字元或超過 48 字', () => {
    for (const name of ['   ', '青青\n旅伴', '旅'.repeat(49)]) {
      expect(validateProfile(name, '')).toMatchObject({ ok: false, field: 'displayName' })
    }
  })

  it('頭像僅接受不含帳密的完整 HTTPS 網址', () => {
    for (const url of [
      'http://example.test/a',
      'https://secret@example.test/a',
      'data:image/png,x',
    ]) {
      expect(validateProfile('青青旅伴', url)).toMatchObject({ ok: false, field: 'photoUrl' })
    }
  })
})
