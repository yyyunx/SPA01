import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { createVerifiedAccount, loginAs } from './verified-account'

async function invite(page: Page) {
  await page.getByRole('button', { name: '邀請旅伴', exact: true }).click()
  await page.getByRole('button', { name: '產生一次性連結' }).click()
  const link = page.getByLabel('邀請連結')
  await expect(link).toBeVisible()
  const address = await link.inputValue()
  await page.getByRole('button', { name: '關閉邀請' }).click()
  return address
}

test('旅伴開著頁面時可看到降權，移除後清除資料，封存後只可檢視', async ({
  browser,
  page,
  request,
}) => {
  const [owner, traveler] = await Promise.all([
    createVerifiedAccount(request),
    createVerifiedAccount(request),
  ])
  await page.goto('/trips')
  await loginAs(page, owner)
  await page.getByRole('button', { name: '建立旅程', exact: true }).click()
  await page.getByLabel('旅程名稱', { exact: true }).fill('角色驗收旅程')
  await page.getByLabel('目的地', { exact: true }).fill('台南')
  await page.getByLabel('開始日期', { exact: true }).fill('2026-12-04')
  await page.getByLabel('結束日期', { exact: true }).fill('2026-12-05')
  await page.getByRole('button', { name: '儲存旅程', exact: true }).click()
  await expect(page.getByRole('heading', { name: '角色驗收旅程' })).toBeVisible()
  const inviteAddress = await invite(page)

  const otherBrowser = await browser.newContext({ viewport: page.viewportSize() ?? undefined })
  try {
    const guest = await otherBrowser.newPage()
    await guest.goto(inviteAddress)
    await loginAs(guest, traveler)
    await guest.getByRole('button', { name: '確認加入旅程' }).click()
    await expect(guest.getByRole('heading', { name: '角色驗收旅程' })).toBeVisible()
    await expect(guest.getByLabel('目前角色')).toHaveText('編輯者')

    await page.getByRole('button', { name: '管理成員', exact: true }).click()
    await page.getByLabel('旅伴的角色', { exact: true }).selectOption('viewer')
    await expect(guest.getByLabel('目前角色')).toHaveText('檢視者')
    await expect(guest.getByRole('heading', { name: '角色驗收旅程' })).toBeVisible()
    const guestList = await otherBrowser.newPage()
    await guestList.goto('/trips')
    await expect(guestList.getByRole('link', { name: /角色驗收旅程/ })).toBeVisible()
    await page.getByRole('button', { name: '移除旅伴', exact: true }).click()
    await page.getByRole('button', { name: '確認移除', exact: true }).click()
    await expect(guest.getByRole('heading', { name: '旅程存取已結束' })).toBeVisible()
    await expect(guest.getByRole('heading', { name: '角色驗收旅程' })).toHaveCount(0)
    await expect(guestList.getByRole('heading', { name: '還沒有旅程' })).toBeVisible()
    await guest.reload()
    await expect(guest.getByRole('heading', { name: '旅程存取已結束' })).toBeVisible()

    await page.getByRole('button', { name: '關閉成員管理', exact: true }).click()
    await guest.goto(await invite(page))
    await guest.getByRole('button', { name: '確認加入旅程' }).click()
    await expect(guest.getByLabel('目前角色')).toHaveText('編輯者')
    await guest.getByRole('button', { name: '退出旅程', exact: true }).click()
    await guest.getByRole('button', { name: '確認退出', exact: true }).click()
    await expect(guest.getByRole('heading', { name: '還沒有旅程' })).toBeVisible()
    await guest.goto(await invite(page))
    await guest.getByRole('button', { name: '確認加入旅程' }).click()
    await expect(guest.getByLabel('目前角色')).toHaveText('編輯者')
    const archiveInvite = await invite(page)
    await expect(guestList.getByRole('link', { name: /角色驗收旅程/ })).toBeVisible()
    await page.getByRole('button', { name: '封存旅程', exact: true }).click()
    await page.getByRole('button', { name: '確認封存', exact: true }).click()
    await expect(page.getByText('旅程已封存', { exact: true })).toBeVisible()
    await expect(page.getByRole('heading', { name: '角色驗收旅程' })).toBeVisible()
    await expect(page.getByRole('button', { name: '編輯旅程', exact: true })).toHaveCount(0)
    await expect(guest.getByText('旅程已封存', { exact: true })).toBeVisible()
    await expect(guestList.getByText('已封存', { exact: true })).toBeVisible()
    await guest.goto(archiveInvite)
    await expect(guest.getByRole('alert')).toContainText('旅程可能已封存')
    await expect(guest.getByRole('button', { name: '確認加入旅程' })).toHaveCount(0)
  } finally {
    await otherBrowser.close()
  }
})
