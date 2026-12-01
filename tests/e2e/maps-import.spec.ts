import { expect, test } from '@playwright/test'
import { createVerifiedAccount, loginAs } from './verified-account'

test('Maps 完整連結預填、座標補名稱、短連結手填，恢復預覽後確認同名並實際匯入', async ({
  page,
  request,
}) => {
  let externalRequests = 0
  await page.route(
    (url) => ['www.google.com', 'maps.app.goo.gl', 'goo.gl'].includes(url.hostname),
    (route) => {
      externalRequests++
      return route.abort()
    },
  )
  await page.route('https://tiles.openfreemap.org/**', (route) => route.abort())
  await page.goto('/trips')
  await loginAs(page, await createVerifiedAccount(request))
  await page.getByRole('button', { name: '建立旅程', exact: true }).click()
  await page.getByLabel('旅程名稱', { exact: true }).fill('Maps 匯入驗收')
  await page.getByLabel('目的地', { exact: true }).fill('台南')
  await page.getByLabel('開始日期', { exact: true }).fill('2026-12-04')
  await page.getByLabel('結束日期', { exact: true }).fill('2026-12-04')
  await page.getByRole('button', { name: '儲存旅程', exact: true }).click()
  await page.getByRole('button', { name: '景點收藏', exact: true }).click()
  await page.getByRole('button', { name: '批次匯入', exact: true }).click()
  await expect(
    page.getByRole('option', { name: 'Google Maps：每行一個連結', exact: true }),
  ).toHaveCount(1)
  await page.getByLabel('匯入格式').selectOption('maps')
  await page
    .getByLabel('匯入內容')
    .fill(
      'https://www.google.com/maps/search/?api=1&query=自己的展館\nhttps://www.google.com/maps/search/?api=1&query=23%2C120\nhttps://maps.app.goo.gl/example',
    )
  await page.getByRole('button', { name: '預覽匯入', exact: true }).click()
  const rows = page.getByRole('list', { name: '匯入預覽' }).getByRole('listitem')
  await expect(rows).toHaveCount(3)
  await expect(rows.nth(0).getByLabel('景點名稱', { exact: true })).toHaveValue('自己的展館')
  await expect(rows.nth(0).getByLabel('緯度', { exact: true })).toHaveValue('')
  await expect(rows.nth(1).getByLabel('緯度', { exact: true })).toHaveValue('23')
  await rows.nth(1).getByLabel('景點名稱', { exact: true }).fill('自己的展館')
  await rows.nth(2).getByLabel('景點名稱', { exact: true }).fill('自己填的公園')
  await page.reload()
  await page.getByRole('button', { name: '景點收藏', exact: true }).click()
  await page.getByRole('button', { name: '批次匯入', exact: true }).click()
  await expect(rows.nth(0)).toContainText('搜尋文字')
  await expect(rows.nth(2)).toContainText('手動')
  await rows.nth(0).getByLabel('確認保留同名景點').check()
  await rows.nth(1).getByLabel('確認保留同名景點').check()
  await page.getByRole('button', { name: '確認匯入 3 個景點', exact: true }).click()
  await expect(page.getByText('本批已確認匯入 3 筆，失敗 0 筆。', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '關閉批次匯入', exact: true }).click()
  await expect(page.getByRole('list', { name: '已收藏景點' }).getByRole('listitem')).toHaveCount(
    3,
  )
  expect(externalRequests).toBe(0)
})
