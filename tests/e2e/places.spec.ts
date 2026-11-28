import { expect, test } from '@playwright/test'
import type { APIRequestContext, Page } from '@playwright/test'
import { createVerifiedAccount, loginAs } from './verified-account'

async function openNewTrip(page: Page, request: APIRequestContext) {
  const account = await createVerifiedAccount(request)
  await page.goto('/trips')
  await loginAs(page, account)
  await page.getByRole('button', { name: '建立旅程', exact: true }).click()
  await page.getByLabel('旅程名稱', { exact: true }).fill('景點驗收旅程')
  await page.getByLabel('目的地', { exact: true }).fill('台南')
  await page.getByLabel('開始日期', { exact: true }).fill('2026-12-04')
  await page.getByLabel('結束日期', { exact: true }).fill('2026-12-04')
  await page.getByRole('button', { name: '儲存旅程', exact: true }).click()
  await expect(page.getByRole('heading', { name: '景點驗收旅程' })).toBeVisible()
}

test('底圖失效時仍可搜尋有來源的示範景點，收藏後可在旅程重新開啟', async ({ page, request }) => {
  await page.route('https://tiles.openfreemap.org/**', (route) => route.abort())
  await openNewTrip(page, request)
  await page.getByRole('button', { name: '景點收藏', exact: true }).click()
  await expect(page.getByText('底圖暫時無法顯示', { exact: false })).toBeVisible()
  await page.getByRole('searchbox', { name: '搜尋景點' }).fill('安平古堡')
  const result = page
    .getByRole('list', { name: '示範景點' })
    .getByRole('listitem')
    .filter({ hasText: '安平古堡' })
  await expect(result.getByText('示範景點', { exact: true })).toBeVisible()
  await result.getByRole('button', { name: '加入收藏', exact: true }).click()
  await expect(page.getByLabel('緯度', { exact: true })).toHaveValue('23.00092')
  await expect(page.getByLabel('經度', { exact: true })).toHaveValue('120.16062')
  await page.getByRole('button', { name: '儲存景點', exact: true }).click()
  const saved = page.getByRole('list', { name: '已收藏景點' })
  await expect(saved.getByText('安平古堡', { exact: true })).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: '景點收藏', exact: true }).click()
  await expect(saved.getByText('安平古堡', { exact: true })).toBeVisible()
})

test('兩個已登入的旅伴同步看到新收藏，檢視者沒有修改操作', async ({ browser, page, request }) => {
  await page.route('https://tiles.openfreemap.org/**', (route) => route.abort())
  await openNewTrip(page, request)
  await page.getByRole('button', { name: '邀請旅伴', exact: true }).click()
  await page.getByLabel('邀請角色').selectOption('viewer')
  await page.getByRole('button', { name: '產生一次性連結' }).click()
  const link = page.getByLabel('邀請連結')
  await expect(link).toBeVisible()
  const address = await link.inputValue()
  await page.getByRole('button', { name: '關閉邀請' }).click()

  const fellow = await browser.newContext({ viewport: page.viewportSize() ?? undefined })
  try {
    const guest = await fellow.newPage()
    await guest.route('https://tiles.openfreemap.org/**', (route) => route.abort())
    await guest.goto(address)
    await loginAs(guest, await createVerifiedAccount(request))
    await guest.getByRole('button', { name: '確認加入旅程' }).click()
    await guest.getByRole('button', { name: '景點收藏', exact: true }).click()
    await expect(guest.getByText('還沒有收藏景點', { exact: false })).toBeVisible()

    await page.getByRole('button', { name: '景點收藏', exact: true }).click()
    await page.getByRole('button', { name: '新增景點', exact: true }).click()
    await page.getByLabel('景點名稱', { exact: true }).fill('集合位置')
    await page.getByLabel('主要分類').selectOption('activity')
    await page.getByLabel('緯度', { exact: true }).fill('23.001')
    await page.getByLabel('經度', { exact: true }).fill('120.160')
    await page.getByRole('button', { name: '儲存景點' }).click()
    await expect(guest.getByRole('heading', { name: '集合位置' })).toBeVisible()
    await guest.getByLabel('分類篩選').selectOption('food')
    await expect(guest.getByText('沒有符合條件的收藏。')).toBeVisible()
    await guest.getByLabel('分類篩選').selectOption('activity')
    await expect(guest.getByRole('heading', { name: '集合位置' })).toBeVisible()
    await expect(guest.getByRole('button', { name: '新增景點', exact: true })).toHaveCount(0)
    await expect(guest.getByRole('button', { name: '編輯', exact: true })).toHaveCount(0)
    await page.getByRole('button', { name: '移除', exact: true }).click()
    await page.getByRole('button', { name: '確認移除景點', exact: true }).click()
    await expect(guest.getByRole('heading', { name: '集合位置' })).toHaveCount(0)
  } finally {
    await fellow.close()
  }
})

test('實際 OpenFreeMap 圖磚可顯示並以瀏覽器點擊選出座標', async ({ page, request }) => {
  test.skip(process.env.TRIPSYNC_REAL_MAP !== '1', '透過 TRIPSYNC_REAL_MAP=1 執行外部地圖驗收。')
  test.setTimeout(60000)
  const realTile = page.waitForResponse(
    (response) =>
      response.ok() &&
      new URL(response.url()).hostname === 'tiles.openfreemap.org' &&
      /\.(pbf|mvt)(?:\?|$)/u.test(response.url()),
    { timeout: 35000 },
  )
  await openNewTrip(page, request)
  await page.getByRole('button', { name: '景點收藏', exact: true }).click()
  const map = page.getByRole('region', { name: '景點地圖' })
  await expect(map.locator('[data-map-ready]')).toHaveAttribute('data-map-ready', 'true', {
    timeout: 20000,
  })
  await realTile
  await map.locator('canvas').click()
  await expect(page.getByLabel('緯度', { exact: true })).toHaveValue(/^2[23]\.\d+$/u)
  await expect(page.getByLabel('經度', { exact: true })).toHaveValue(/^120\.\d+$/u)
  await page.getByLabel('景點名稱', { exact: true }).fill('底圖選點驗收')
  await page.getByRole('button', { name: '儲存景點', exact: true }).click()
  await expect(
    page.getByRole('list', { name: '已收藏景點' }).getByText('底圖選點驗收'),
  ).toBeVisible()
})
