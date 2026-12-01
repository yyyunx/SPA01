import { expect, test } from '@playwright/test'
import { createVerifiedAccount, loginAs } from './verified-account'

test('本人可保存個人上限，使用額隨應分攤支出更新，超支與清除上限不影響旅程總預算', async ({
  page,
  request,
}) => {
  await page.goto('/trips')
  await loginAs(page, await createVerifiedAccount(request))
  await page.getByRole('button', { name: '建立旅程', exact: true }).click()
  await page.getByLabel('旅程名稱', { exact: true }).fill('個人預算驗收')
  await page.getByLabel('目的地', { exact: true }).fill('台南')
  await page.getByLabel('開始日期', { exact: true }).fill('2026-12-04')
  await page.getByLabel('結束日期', { exact: true }).fill('2026-12-04')
  await page.getByRole('button', { name: '儲存旅程', exact: true }).click()
  await page.getByRole('button', { name: '旅費分帳', exact: true }).click()
  await page.getByLabel('旅程總預算', { exact: true }).fill('100.00')
  await page.getByRole('button', { name: '儲存財務設定', exact: true }).click()
  const personal = page.getByRole('region', { name: '我的個人預算', exact: true })
  await expect(personal).toBeVisible()
  await personal.getByRole('button', { name: '設定個人預算', exact: true }).click()
  await personal.getByLabel('個人預算上限', { exact: true }).fill('40.00')
  await personal.getByRole('button', { name: '儲存個人預算', exact: true }).click()
  await expect(personal.getByText('個人預算已儲存。', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '新增支出', exact: true }).click()
  await page.getByLabel('支出名稱', { exact: true }).fill('本人旅費')
  await page.getByLabel('支出金額', { exact: true }).fill('50.01')
  await page.getByRole('button', { name: '儲存支出', exact: true }).click()
  await expect(personal.getByRole('group', { name: '本人應負擔', exact: true })).toContainText(
    'TWD 50.01',
  )
  await expect(personal.getByRole('group', { name: '個人超支', exact: true })).toContainText(
    'TWD 10.01',
  )
  await page.reload()
  await page.getByRole('button', { name: '旅費分帳', exact: true }).click()
  await expect(personal.getByRole('group', { name: '個人超支', exact: true })).toContainText(
    'TWD 10.01',
  )
  await personal.getByRole('button', { name: '設定個人預算', exact: true }).click()
  await personal.getByLabel('個人預算上限', { exact: true }).fill('')
  await personal.getByRole('button', { name: '儲存個人預算', exact: true }).click()
  await expect(personal.getByRole('group', { name: '個人剩餘', exact: true })).toContainText(
    '未設定個人上限',
  )
  await expect(page.getByRole('region', { name: '旅程預算', exact: true })).toContainText(
    'TWD 100.00',
  )
})
