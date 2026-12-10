import { expect, it } from 'vitest'
import { getReturnPath } from '../../src/account/account-routes'

it('繼續登入後的站內流程，保持舊網址相容並拒絕不安全的返回位置', () => {
  const invitation = '/invite/trip-example/token-example'
  expect(getReturnPath('', { returnTo: invitation })).toBe(invitation)
  expect(getReturnPath('?next=%2Fguest%2Fimport', null)).toBe('/guest/import')
  for (const returnTo of ['//example.org', '/\\example.org', '/login', 'https://example.org', 17]) {
    expect(getReturnPath('', { returnTo })).toBe('/profile')
  }
})
