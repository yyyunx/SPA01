import { expect, it } from 'vitest'
import { memberLabel } from '../../src/trips/member-label'

it('同名旅伴各有旅程限定的辨識碼，快照名稱變更不影響碼', () => {
  const id = 'firebase-test-account-1234567890'
  const label = memberLabel('trip-a', id, '旅伴')
  expect(label).toMatch(/^旅伴 · [0-9A-Z]{13}$/u)
  expect(label).not.toContain(id)
  expect(label).not.toBe(memberLabel('trip-a', 'firebase-test-account-1234567891', '旅伴'))
  expect(label).not.toBe(memberLabel('trip-b', id, '旅伴'))
  expect(memberLabel('trip-a', id, '舊暱稱')).toBe(label.replace('旅伴', '舊暱稱'))
})
