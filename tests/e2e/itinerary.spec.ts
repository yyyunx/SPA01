import { expect, test } from '@playwright/test'
import type { APIRequestContext, Page } from '@playwright/test'
import { createAccount, loginAs } from './account-fixture'

async function createTripForItinerary(page: Page, request: APIRequestContext, name: string) {
  const account = await createAccount(request)
  await page.route('https://tiles.openfreemap.org/**', (route) => route.abort())
  await page.goto('/trips')
  await loginAs(page, account)
  await page.getByRole('button', { name: '建立旅程', exact: true }).click()
  await page.getByLabel('旅程名稱', { exact: true }).fill(name)
  await page.getByLabel('目的地', { exact: true }).fill('台南')
  await page.getByLabel('開始日期', { exact: true }).fill('2026-12-04')
  await page.getByLabel('結束日期', { exact: true }).fill('2026-12-05')
  await page.getByRole('button', { name: '儲存旅程', exact: true }).click()
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible({ timeout: 20000 })
  return account
}

async function addFixedForTest(page: Page, name: string) {
  await page.getByText('新增固定活動', { exact: true }).click()
  await page.getByLabel('固定活動名稱').fill(name)
  await page.getByRole('button', { name: '加入固定活動', exact: true }).click()
}

test('可用收藏編排並發布當日時間軸，另一工作階段會看到新版與未排篩選', async ({
  browser,
  page,
  request,
}) => {
  test.setTimeout(90000)
  const account = await createTripForItinerary(page, request, '手排行程驗收')
  await page.getByRole('button', { name: '景點收藏', exact: true }).click()
  await page.getByRole('button', { name: '新增景點', exact: true }).click()
  await page.getByLabel('景點名稱', { exact: true }).fill('早上集合點')
  await page.getByRole('button', { name: '儲存景點', exact: true }).click()
  await expect(
    page.getByRole('list', { name: '已收藏景點' }).getByText('早上集合點'),
  ).toBeVisible()
  await page.getByRole('button', { name: '標記必去', exact: true }).click()
  await expect(
    page.getByRole('list', { name: '已收藏景點' }).getByText('必去', { exact: true }),
  ).toBeVisible()
  await page.getByRole('button', { name: '每日行程', exact: true }).click()
  await page.getByRole('button', { name: '編輯當日行程', exact: true }).click()
  await expect(page.getByText('尚未排入的必去景點 早上集合點。')).toBeVisible()
  await page.getByLabel('選擇收藏景點').selectOption({ label: '早上集合點' })
  await page.getByRole('button', { name: '加入時間軸', exact: true }).click()
  await expect(
    page
      .getByRole('list', { name: '當日時間軸' })
      .getByRole('heading', { name: '早上集合點', exact: true }),
  ).toBeVisible()

  const secondBrowser = await browser.newContext({ viewport: page.viewportSize() ?? undefined })
  try {
    const second = await secondBrowser.newPage()
    await second.goto(page.url())
    await loginAs(second, account)
    await second.getByRole('button', { name: '編輯當日行程', exact: true }).click()
    await second.getByText('進階設定', { exact: true }).click()
    await second.getByLabel('可用時間結束').fill('17:00')
    await second.getByText('新增固定活動', { exact: true }).click()
    await second.getByLabel('固定活動名稱').fill('第二工作階段安排')
    await second.getByLabel('固定開始時間').fill('10:30')
    await second.getByRole('button', { name: '加入固定活動', exact: true }).click()
    await page.getByRole('button', { name: '儲存共用行程', exact: true }).click()
    await expect(page.getByText('已儲存共用行程。')).toBeVisible()
    await expect(second.getByText('旅伴已更新這天的行程', { exact: false })).toBeVisible()
    await expect(second.getByRole('button', { name: '儲存共用行程', exact: true })).toBeDisabled()
    await expect(second.getByLabel('可用時間結束')).toHaveValue('17:00')
    await second.getByRole('button', { name: '載入已存行程', exact: true }).click()
    await expect(second.getByLabel('可用時間結束')).toHaveValue('17:00')
    await expect(
      second
        .getByRole('list', { name: '當日時間軸' })
        .getByRole('heading', { name: '早上集合點', exact: true }),
    ).toBeVisible()
    await expect(
      second
        .getByRole('list', { name: '當日時間軸' })
        .getByRole('heading', { name: '第二工作階段安排', exact: true }),
    ).toBeVisible()

    await page.getByRole('button', { name: '景點收藏', exact: true }).click()
    const filter = page.getByLabel('只顯示未排入景點')
    await expect(page.getByRole('list', { name: '已收藏景點' })).toContainText('早上集合點')
    await page.getByText('只顯示未排入景點', { exact: true }).click()
    await expect(filter).toBeChecked()
    await expect(page.getByText('沒有符合條件的收藏。')).toBeVisible()
  } finally {
    await secondBrowser.close()
  }
})

test('衝突會攔截儲存，切換日期仍保留離線草稿並可回線提交', async ({ page, request }) => {
  test.setTimeout(50000)
  await createTripForItinerary(page, request, '離線固定活動驗收')
  await page.getByRole('button', { name: '編輯當日行程' }).click()
  await page.getByText('新增固定活動', { exact: true }).click()
  await page.getByLabel('固定活動名稱').fill('已訂導覽')
  await page.getByLabel('固定開始時間').fill('10:00')
  await page.getByRole('button', { name: '加入固定活動' }).click()
  const save = page.getByRole('button', { name: '儲存共用行程' })
  await expect(save).toBeEnabled()

  await page.getByLabel('固定活動名稱').fill('另一場導覽')
  await page.getByRole('button', { name: '加入固定活動' }).click()
  await expect(page.getByText('時間重疊。', { exact: false })).toBeVisible()
  await expect(save).toBeDisabled()
  await page.getByLabel('另一場導覽的開始時間').fill('11:00')
  await expect(page.getByText('缺少位置資料', { exact: false })).toBeVisible()
  await page.getByText('進階設定', { exact: true }).click()
  await page.getByText('手動覆寫交通時間', { exact: true }).click()
  await page.getByLabel('已訂導覽 → 另一場導覽（分鐘）', { exact: true }).fill('0')
  await expect(page.getByText('手動交通 0 分鐘', { exact: false })).toBeVisible()
  await expect(save).toBeEnabled()
  await page.getByLabel('更多操作（另一場導覽）', { exact: true }).click()
  await page
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { name: '另一場導覽' }) })
    .getByRole('button', { name: '移除項目' })
    .click()
  await expect(save).toBeEnabled()

  await page.context().setOffline(true)
  await expect(page.getByText('草稿留在目前工作區。', { exact: false })).toBeVisible()
  await page.getByLabel('已訂導覽的開始時間').fill('10:30')
  await page.getByRole('button', { name: '12月5日', exact: true }).click()
  await page.getByRole('button', { name: '12月4日', exact: true }).click()
  await expect(page.getByLabel('已訂導覽的開始時間')).toHaveValue('10:30')
  await expect(save).toBeDisabled()
  await page.context().setOffline(false)
  await expect(save).toBeEnabled({ timeout: 15000 })
  await save.click()
  await expect(page.getByText('已儲存共用行程。')).toBeVisible()
  await page.reload()
  const timeline = page.getByRole('list', { name: '當日時間軸' })
  await expect(timeline).toBeVisible({ timeout: 15000 })
  const row = timeline
    .getByRole('listitem')
    .filter({ hasText: '已訂導覽' })
  await expect(row.getByText('固定活動', { exact: true })).toBeVisible()
  await expect(row).toContainText('10:30')
  await page.getByRole('button', { name: '編輯旅程', exact: true }).click()
  await page.getByLabel('旅程時區', { exact: true }).fill('Asia/Tokyo')
  const saveTrip = page.getByRole('button', { name: '儲存旅程', exact: true })
  await expect(saveTrip).toBeDisabled()
  await page.getByLabel('確認變更時區並重新驗證已排行程').check()
  await saveTrip.click()
  await expect(page.getByText('旅程已更新。')).toBeVisible()
  await expect(row).toContainText('10:30')
})

test('目的日更新會使跨日預覽失效，解決衝突後只在目的日保留項目', async ({
  browser,
  page,
  request,
}) => {
  test.setTimeout(65000)
  const account = await createTripForItinerary(page, request, '跨日交易驗收')
  await page.getByRole('button', { name: '編輯當日行程', exact: true }).click()
  await addFixedForTest(page, '已訂散步導覽')
  await page.getByRole('button', { name: '儲存共用行程', exact: true }).click()
  await expect(page.getByText('已儲存共用行程。')).toBeVisible()
  await page.getByRole('button', { name: '移至其他日期', exact: true }).click()
  await page.getByLabel('目的日期').selectOption({ label: '12月5日' })
  await page.getByRole('button', { name: '預覽跨日移動', exact: true }).click()
  const apply = page.getByRole('button', { name: '確認跨日移動', exact: true })
  await expect(apply).toBeEnabled()

  const peer = await browser.newContext({ viewport: page.viewportSize() ?? undefined })
  try {
    const second = await peer.newPage()
    await second.goto(page.url())
    await loginAs(second, account)
    await second.getByRole('button', { name: '12月5日', exact: true }).click()
    await second.getByRole('button', { name: '編輯當日行程', exact: true }).click()
    await addFixedForTest(second, '同期已安排活動')
    const saveTarget = second.getByRole('button', { name: '儲存共用行程', exact: true })
    await page.context().setOffline(true)
    await expect(apply).toBeDisabled()
    await saveTarget.click()
    await expect(second.getByText('已儲存共用行程。')).toBeVisible()
    await page.context().setOffline(false)
    await expect(page.getByText('來源日或目的日已有新版', { exact: false })).toBeVisible()
    await expect(apply).toBeDisabled()
    await page.getByRole('button', { name: '重新預覽跨日移動', exact: true }).click()
    await expect(page.getByText('目的日有時間衝突', { exact: false })).toBeVisible()
    await expect(
      page.getByText('同期已安排活動 → 已訂散步導覽', { exact: false }).first(),
    ).toBeVisible()
    await expect(apply).toBeDisabled()

    await second.getByRole('button', { name: '編輯當日行程', exact: true }).click()
    await second.getByLabel('更多操作（同期已安排活動）', { exact: true }).click()
    await second.getByRole('button', { name: '移除項目', exact: true }).click()
    await saveTarget.click()
    await expect(second.getByText('已儲存共用行程。')).toBeVisible()
    await expect(page.getByText('來源日或目的日已有新版', { exact: false })).toBeVisible()
    await page.getByRole('button', { name: '重新預覽跨日移動', exact: true }).click()
    await expect(apply).toBeEnabled()
    await apply.click()
    await expect(page.getByText('已移至12月5日。')).toBeVisible()
    await expect(page.getByRole('heading', { name: '已訂散步導覽', exact: true })).toHaveCount(0)
    await page.getByRole('button', { name: '12月5日', exact: true }).click()
    await expect(page.getByRole('heading', { name: '已訂散步導覽', exact: true })).toHaveCount(1)
    await expect(second.getByRole('heading', { name: '已訂散步導覽', exact: true })).toHaveCount(
      1,
    )
  } finally {
    await peer.close()
  }
})
