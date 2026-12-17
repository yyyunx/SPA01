import { expect, test } from '@playwright/test'
import { createAccount, loginAs } from './account-fixture'
import type { APIRequestContext, Page } from '@playwright/test'

async function openImport(page: Page, request: APIRequestContext) {
  await page.route('https://tiles.openfreemap.org/**', (route) => route.abort())
  await page.goto('/trips')
  await loginAs(page, await createAccount(request))
  await page.getByRole('button', { name: '建立旅程', exact: true }).click()
  await page.getByLabel('旅程名稱', { exact: true }).fill('批次匯入驗收')
  await page.getByLabel('目的地', { exact: true }).fill('自己的旅行地')
  await page.getByLabel('開始日期', { exact: true }).fill('2026-12-04')
  await page.getByLabel('結束日期', { exact: true }).fill('2026-12-04')
  await page.getByRole('button', { name: '儲存旅程', exact: true }).click()
  await page.getByRole('button', { name: '景點收藏', exact: true }).click()
  await page.getByRole('button', { name: '批次匯入', exact: true }).click()
  await expect(page.getByRole('heading', { name: '一次收藏下一段旅程' })).toBeFocused()
}

test('CSV 匯入可預覽修正、跳過錯列、確認同名，未知位置與營業時間如實保留', async ({
  page,
  request,
}) => {
  await openImport(page, request)
  await page.getByLabel('匯入格式').selectOption('csv')
  await page
    .getByLabel('匯入內容')
    .fill('景點名稱,緯度,經度,分類\n自己的展館,91,120, CULTURE \n自己的展館,,,自然戶外\n,,,')
  await page.getByRole('button', { name: '預覽匯入', exact: true }).click()
  const rows = page.getByRole('list', { name: '匯入預覽' }).getByRole('listitem')
  await expect(rows).toHaveCount(3)
  await expect(rows.nth(0).getByRole('combobox', { name: '分類', exact: true })).toHaveValue(
    'culture',
  )
  await expect(rows.nth(1).getByRole('combobox', { name: '分類', exact: true })).toHaveValue(
    'nature',
  )
  await expect(rows.nth(0).getByRole('alert')).toContainText('座標範圍')
  await rows.nth(0).getByLabel('緯度', { exact: true }).fill('23')
  await rows.nth(1).getByLabel('確認保留同名景點').check()
  await rows.nth(0).getByLabel('確認保留同名景點').check()
  await rows.nth(2).getByLabel('跳過此列').check()
  await page.getByRole('button', { name: '確認匯入 2 個景點', exact: true }).click()
  await expect(page.getByText('本批已確認匯入 2 筆，失敗 0 筆。', { exact: true })).toBeVisible()
  await page.screenshot({
    path: `test-results/t22-${test.info().project.name}.png`,
    fullPage: true,
  })
  await page.getByRole('button', { name: '關閉批次匯入', exact: true }).click()
  const saved = page.getByRole('list', { name: '已收藏景點' }).getByRole('listitem')
  await expect(saved).toHaveCount(2)
  await expect(saved.filter({ hasText: '待定位' })).toHaveCount(1)
  await expect(saved.filter({ hasText: '營業時間待確認' })).toHaveCount(2)
  await page.reload()
  await page.getByRole('button', { name: '景點收藏', exact: true }).click()
  await page.getByRole('button', { name: '批次匯入', exact: true }).click()
  await expect(page.getByText('已恢復預覽，繼續時會向伺服器核對已匯入列。')).toBeVisible()
  await page.getByRole('button', { name: '確認匯入 2 個景點', exact: true }).click()
  await expect(page.getByText('本批已確認匯入 2 筆，失敗 0 筆。', { exact: true })).toBeVisible()
  await expect(page.getByText('已匯入，本次未新增', { exact: true })).toHaveCount(2)
  await expect(page.getByText('2 / 60 個景點', { exact: true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('CSV 檔案拒絕錯誤編碼，離線保留預覽，連線後實際保存', async ({ page, request, context }) => {
  await openImport(page, request)
  const file = page.getByLabel('或選擇 UTF-8 CSV 檔案（最多 128 KB）')
  await file.setInputFiles({
    name: 'bad.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from([0xff, 0xfe, 0x4e, 0]),
  })
  await expect(page.getByRole('alert')).toContainText('UTF-8')
  await file.setInputFiles({
    name: '自己的清單.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('\ufeffname\n"自己的,中文展館"', 'utf8'),
  })
  await expect(page.getByLabel('匯入內容')).toHaveValue('name\n"自己的,中文展館"')
  await page.getByRole('button', { name: '預覽匯入', exact: true }).click()
  await context.setOffline(true)
  try {
    await expect(page.getByRole('button', { name: '確認匯入 1 個景點' })).toBeDisabled()
    await expect(page.getByRole('alert')).toContainText('目前離線')
    await expect(page.getByText('0 / 60 個景點', { exact: true })).toBeVisible()
  } finally {
    await context.setOffline(false)
  }
  await page.getByRole('button', { name: '確認匯入 1 個景點' }).click()
  await expect(page.getByText('本批已確認匯入 1 筆，失敗 0 筆。', { exact: true })).toBeVisible()
  await expect(page.getByRole('list', { name: '已收藏景點' })).toContainText('自己的,中文展館')
})

test('匯入已提交但回應遺失，暫停後重試只恢復同一列，不重複建立收藏', async ({
  page,
  request,
}) => {
  test.setTimeout(45000)
  await openImport(page, request)
  await page.getByLabel('匯入內容').fill('回應遺失的展館\n下一個公園')
  await page.getByRole('button', { name: '預覽匯入', exact: true }).click()
  let committed!: () => void, release!: () => void
  const committedAtServer = new Promise<void>((resolve) => {
    committed = resolve
  })
  const dropReply = new Promise<void>((resolve) => {
    release = resolve
  })
  let intercepted = false
  await page.route(
    (url) => url.pathname.endsWith('/documents:commit'),
    async (route) => {
      const payload = route.request().postDataJSON() as {
        writes?: { update?: { name?: string } }[]
      }
      if (
        intercepted ||
        !payload.writes?.some(({ update }) => /\/placeImportRows\//u.test(update?.name ?? ''))
      )
        return route.continue()
      intercepted = true
      // 真正寫入 Emulator 後，只阻斷送回瀏覽器的回應。
      const response = await route.fetch()
      expect(response.ok()).toBe(true)
      committed()
      await dropReply
      await route.abort('failed')
    },
  )
  try {
    await page.getByRole('button', { name: '確認匯入 2 個景點' }).click()
    await committedAtServer
    await page.getByRole('button', { name: '完成目前一列後暫停' }).click()
  } finally {
    release()
  }
  await expect(page.getByRole('button', { name: '關閉批次匯入' })).toBeEnabled({ timeout: 15000 })
  await page.reload()
  await page.getByRole('button', { name: '景點收藏', exact: true }).click()
  await page.getByRole('button', { name: '批次匯入', exact: true }).click()
  await page.getByRole('button', { name: '確認匯入 2 個景點' }).click()
  await expect(page.getByText('本批已確認匯入 2 筆，失敗 0 筆。', { exact: true })).toBeVisible()
  await expect(page.getByText('已匯入，本次未新增', { exact: true })).toHaveCount(1)
  await expect(page.getByText('2 / 60 個景點', { exact: true })).toBeVisible()
  await expect(page.getByRole('list', { name: '已收藏景點' }).getByRole('listitem')).toHaveCount(
    2,
  )
})

test('私人匯入只顯示純文字，跨分頁登出及換帳號清除預覽並保留訪客資料', async ({
  page, request, context,
}) => {
  await openImport(page, request)
  const url = page.url()
  const label = '<img src=x onerror="document.title=123">高雄 & 海景'
  await page.getByLabel('匯入內容').fill(label)
  await page.getByRole('button', { name: '預覽匯入', exact: true }).click()
  await page.getByRole('button', { name: '確認匯入 1 個景點' }).click()
  const list = page.getByRole('list', { name: '已收藏景點' })
  await expect(list).toContainText(label)
  await expect(list.locator('img[src=x]')).toHaveCount(0)
  const hasPreview = () => page.evaluate(() =>
    Object.keys(sessionStorage).some((key) => key.startsWith('tripsync-place-import-v1:')))
  expect(await hasPreview()).toBe(true)
  await page.evaluate(() => sessionStorage.setItem('tripsync-custom-guest-v1', '保留訪客草稿'))
  const previousDb = await page.evaluateHandle(async () => {
    const path = '/src/lib/firestore.ts'
    return (await import(/* @vite-ignore */ path)).getTripFirestore()
  })
  const profile = await context.newPage()
  await profile.goto('/profile')
  await profile.getByRole('button', { name: '登出' }).click()
  await expect(page.getByRole('heading', { name: '登入 TripSync' })).toBeVisible()
  expect(await hasPreview()).toBe(false)
  expect(await page.evaluate(() => sessionStorage.getItem('tripsync-custom-guest-v1'))).toBe('保留訪客草稿')
  await loginAs(page, await createAccount(request))
  await expect(page.getByText('旅程存取已結束')).toBeVisible()
  expect(await page.evaluate(async (old) => {
    const path = '/src/lib/firestore.ts'
    return old !== (await import(/* @vite-ignore */ path)).getTripFirestore()
  }, previousDb)).toBe(true)
  await page.goto(url)
  await expect(page.getByText('旅程存取已結束')).toBeVisible()
  await expect(page.getByText('批次匯入驗收')).toHaveCount(0)
  await expect(page.getByText(label)).toHaveCount(0)
})
