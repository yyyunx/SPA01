import { expect, test } from '@playwright/test'
import { createAccount, loginAs } from './account-fixture'

test('擁有者分享角色邀請，兩個獨立帳號只能有一人完成加入', async ({ browser, page, request }) => {
  const [owner, first, second] = await Promise.all([
    createAccount(request),
    createAccount(request),
    createAccount(request),
  ])
  await page.goto('/trips')
  await loginAs(page, owner)
  await page.getByRole('button', { name: '建立旅程', exact: true }).click()
  await page.getByLabel('旅程名稱', { exact: true }).fill('邀請測試台南')
  await page.getByLabel('目的地', { exact: true }).fill('台南')
  await page.getByLabel('開始日期', { exact: true }).fill('2026-12-04')
  await page.getByLabel('結束日期', { exact: true }).fill('2026-12-05')
  await page.getByRole('button', { name: '儲存旅程', exact: true }).click()
  // 首次 Firestore Emulator 連線包含規則冷啟動；不改變功能斷言。
  await expect(page.getByRole('heading', { name: '邀請測試台南' })).toBeVisible({ timeout: 15000 })
  await page.getByRole('button', { name: '邀請旅伴', exact: true }).click()
  await page.getByLabel('邀請角色').selectOption('viewer')
  await page.getByRole('button', { name: '產生一次性連結' }).click()
  const link = page.getByLabel('邀請連結')
  await expect(link).toBeVisible()
  const inviteAddress = await link.inputValue()

  const contexts = await Promise.all([browser.newContext(), browser.newContext()])
  try {
    const pages = await Promise.all(contexts.map((context) => context.newPage()))
    await Promise.all(
      pages.map(async (guest, index) => {
        await guest.goto(inviteAddress)
        await expect(guest).toHaveURL(/\/login$/u)
        if (index === 0) {
          await guest.getByRole('link', { name: '忘記密碼？', exact: true }).click()
          await expect(guest).toHaveURL(/\/forgot-password$/u)
          await guest.getByRole('link', { name: '返回登入', exact: true }).click()
          await guest.reload()
          await expect(guest).toHaveURL(/\/login$/u)
        }
        await loginAs(guest, index === 0 ? first : second)
        await expect(guest.getByRole('heading', { name: '旅程邀請' })).toBeVisible()
        await expect(guest.getByText('檢視者', { exact: true })).toBeVisible()
      }),
    )
    await Promise.all(
      pages.map((guest) => guest.getByRole('button', { name: '確認加入旅程' }).click()),
    )
    await expect
      .poll(async () => {
        const joined = await Promise.all(
          pages.map((guest) => guest.getByRole('heading', { name: '邀請測試台南' }).isVisible()),
        )
        const used = await Promise.all(
          pages.map((guest) => guest.getByText('邀請已使用', { exact: true }).isVisible()),
        )
        return [joined.filter(Boolean).length, used.filter(Boolean).length]
      })
      .toEqual([1, 1])
    for (const guest of pages) {
      if (await guest.getByRole('heading', { name: '邀請測試台南' }).isVisible()) {
        await expect(guest.getByRole('button', { name: '編輯旅程', exact: true })).toHaveCount(0)
      }
    }
  } finally {
    await Promise.all(contexts.map((context) => context.close()))
  }
})
