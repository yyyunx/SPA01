import { expect, test } from '@playwright/test'
import { createVerifiedAccount, loginAs } from './verified-account'

test.use({ timezoneId: 'America/Los_Angeles' })

test('建立、選擇日期、編輯及返回私人旅程，裝置時區不改變旅程日期', async ({
  context,
  page,
  request,
}) => {
  const account = await createVerifiedAccount(request)
  const { email } = account
  await page.goto('/trips')
  await loginAs(page, account)

  await expect(page.getByRole('heading', { name: '我的旅程' })).toBeVisible()
  await expect(page.getByText('還沒有旅程', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '建立旅程', exact: true }).click()
  await page.getByLabel('旅程名稱', { exact: true }).fill('台南巷弄週末')
  await page.getByLabel('目的地', { exact: true }).fill('台南')
  await page.getByLabel('開始日期', { exact: true }).fill('2026-12-04')
  await page.getByLabel('結束日期', { exact: true }).fill('2026-12-06')
  await expect(page.getByLabel('旅程時區', { exact: true })).toHaveValue('Asia/Taipei')
  await page.getByRole('button', { name: '儲存旅程', exact: true }).click()

  await expect(page.getByRole('heading', { name: '台南巷弄週末' })).toBeVisible()
  await expect(page.getByRole('button', { name: '12月4日', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await page.getByRole('button', { name: '12月5日', exact: true }).click()
  await expect(page.getByRole('button', { name: '12月5日', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await page.getByRole('button', { name: '編輯旅程', exact: true }).click()
  await page.getByLabel('旅程名稱', { exact: true }).fill('台南週末旅行')
  const concurrent = await context.newPage()
  await concurrent.goto(page.url())
  await concurrent.getByRole('button', { name: '編輯旅程', exact: true }).click()
  await concurrent.getByLabel('目的地', { exact: true }).fill('安平')
  await concurrent.getByRole('button', { name: '儲存旅程', exact: true }).click()
  await expect(concurrent.getByText('旅程已更新。', { exact: true })).toBeVisible()
  await concurrent.close()
  await page.getByRole('button', { name: '儲存旅程', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('已有新版本')
  await page.getByRole('button', { name: '載入新版並保留草稿' }).click()
  await expect(page.getByLabel('旅程名稱', { exact: true })).toHaveValue('台南週末旅行')
  await expect(page.getByLabel('目的地', { exact: true })).toHaveValue('安平')
  await page.getByRole('button', { name: '儲存旅程', exact: true }).click()
  await expect(page.getByRole('heading', { name: '台南週末旅行' })).toBeVisible()

  await page.getByRole('link', { name: '所有旅程', exact: true }).click()
  const card = page.getByRole('link', { name: /台南週末旅行/ })
  await expect(card).toBeVisible()
  await expect(card).not.toContainText(email)
  await page.getByRole('button', { name: '建立旅程', exact: true }).click()
  await page.getByLabel('旅程名稱', { exact: true }).fill('東京冬日')
  await page.getByLabel('目的地', { exact: true }).fill('東京')
  await page.getByLabel('開始日期', { exact: true }).fill('2027-01-10')
  await page.getByLabel('結束日期', { exact: true }).fill('2027-01-10')
  await page.getByLabel('旅程時區', { exact: true }).fill('Asia/Tokyo')
  await page.getByRole('button', { name: '儲存旅程', exact: true }).click()
  await expect(page.getByRole('heading', { name: '東京冬日' })).toBeVisible()
  await expect(page.getByRole('button', { name: '1月10日', exact: true })).toBeVisible()
  await page.getByRole('link', { name: '所有旅程', exact: true }).click()
  await card.click()
  await expect(page.getByRole('heading', { name: '台南週末旅行' })).toBeVisible()
  await expect(page.getByRole('button', { name: '12月4日', exact: true })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: '台南週末旅行' })).toBeVisible()
})
