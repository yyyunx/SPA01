import { devices, expect, test } from '@playwright/test'
import type { Page, TestInfo } from '@playwright/test'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

async function waitForOfflineReady(page: Page) {
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker?.controller), {
    timeout: 30000,
  }).toBe(true)
}

async function createGuest(page: Page, name: string) {
  await page.getByLabel('旅程名稱', { exact: true }).fill(name)
  await page.getByLabel('目的地', { exact: true }).fill('高雄')
  await page.getByLabel('開始日期', { exact: true }).fill('2026-12-12')
  await page.getByLabel('結束日期', { exact: true }).fill('2026-12-12')
  await page.getByRole('button', { name: '儲存旅程', exact: true }).click()
}

async function capture(page: Page, info: TestInfo, name: string) {
  if (process.env.TRIPSYNC_PWA_EVIDENCE === '1') {
    await page.screenshot({ path: info.outputPath(`${name}.png`) })
  }
}

test('正式建置提供可安裝的 Manifest、圖示及 Service Worker', async ({ page }) => {
  await page.goto('/')
  const manifest = await page.request.get('/manifest.webmanifest')
  expect(manifest.headers()['content-type']).toMatch(/application\/(manifest\+json|json)/u)
  const info = await manifest.json()
  expect(info).toMatchObject({ name: 'TripSync', short_name: 'TripSync', id: '/', start_url: '/', scope: '/', display: 'standalone' })
  expect(info.icons).toEqual(expect.arrayContaining([
    expect.objectContaining({ sizes: '192x192', purpose: 'any' }),
    expect.objectContaining({ sizes: '512x512', purpose: 'any' }),
    expect.objectContaining({ sizes: '512x512', purpose: 'maskable' }),
  ]))
  for (const path of info.icons.map(({ src }: { src: string }) => src)) {
    expect((await page.request.get(path)).headers()['content-type']).toContain('image/png')
  }
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute('href', '/icons/icon-192.png')
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute('href', /apple-touch-icon\.png$/u)
  await waitForOfflineReady(page)
  const devTools = await page.context().newCDPSession(page)
  const diagnosis = await devTools.send('Page.getInstallabilityErrors')
  expect(diagnosis.installabilityErrors).toEqual([])
})

test('首次線上載入後可離線重開 Demo、Guest 與本機景點索引，私人路由保持連線邊界', async ({ context, page }, info) => {
  test.setTimeout(95000)
  await page.goto('/')
  await waitForOfflineReady(page)
  await context.setOffline(true)
  await page.goto('/demo')
  await expect(page.getByRole('heading', { name: '高雄港都三天兩夜好友之旅' })).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: '目前離線' })).toBeVisible()
  await page.getByRole('button', { name: '智慧排程', exact: true }).click()
  await expect(page.getByRole('region', { name: '方案比較' }).getByRole('radio')).toHaveCount(3)
  await expect(page.getByRole('region', { name: '團體公平性' })).toBeVisible()
  await capture(page, info, 'offline-demo')
  await page.getByRole('button', { name: '關閉示範草稿' }).click()
  await page.getByRole('button', { name: '12月5日', exact: true }).click()
  await page.getByRole('button', { name: '行程救援', exact: true }).click()
  const rescue = page.getByRole('region', { name: '行程救援', exact: true })
  await rescue.getByRole('radio', { name: '突然下雨', exact: true }).check()
  await page
    .getByRole('group', { name: '受影響景點' })
    .getByRole('checkbox', { name: '西子灣風景區' })
    .check()
  await page.getByRole('button', { name: '重新規劃行程', exact: true }).click()
  await page.getByRole('button', { name: '套用新行程', exact: true }).click()
  await expect(page.getByRole('list', { name: '示範當日時間軸' })).toContainText('西子灣午餐')

  await page.goto('/guest')
  await createGuest(page, '離線高雄行程')
  await page.getByRole('button', { name: '新增景點', exact: true }).click()
  await page.getByLabel('景點名稱', { exact: true }).fill('蓮池潭風景區')
  await page.getByRole('button', { name: '搜尋', exact: true }).click()
  const candidate = page
    .getByRole('list', { name: '景點搜尋候選' })
    .getByRole('listitem')
    .filter({ hasText: '高雄市左營區蓮潭路' })
  await candidate.getByRole('button', { name: '使用此景點' }).click()
  await page.getByRole('button', { name: '儲存景點', exact: true }).click()
  await page.reload()
  const collection = page.getByRole('list', { name: '本機景點收藏' })
  await expect(collection).toContainText('蓮池潭風景區')
  await capture(page, info, 'offline-guest')
  await collection.getByRole('link', { name: '編輯景點', exact: true }).click()
  await page.reload()
  await expect(page.getByLabel('景點名稱', { exact: true })).toHaveValue('蓮池潭風景區')
  await page.getByText('更多設定（選填）', { exact: true }).click()
  await page.getByRole('checkbox', { name: '記下本人偏好', exact: true }).check()
  await page.getByRole('button', { name: '儲存景點', exact: true }).click()
  await page.getByRole('button', { name: '每日行程', exact: true }).click()
  await page.getByRole('button', { name: '智慧排程', exact: true }).click()
  await expect(page.getByRole('region', { name: '團體公平性' })).toContainText('100%')
  await page.getByRole('button', { name: '套用本機草稿', exact: true }).click()
  await expect(page.getByRole('list', { name: '本機當日時間軸' })).toContainText('蓮池潭風景區')
  await page.goto('/invite/grading-example/offline-synthetic-placeholder')
  await expect(page.getByRole('heading', { name: '這項功能需要網路連線' })).toBeVisible()
  await capture(page, info, 'offline-private')
  const cacheEntries = await page.evaluate(async () => {
    const entries = await Promise.all((await caches.keys()).map(async name => (await (await caches.open(name)).keys()).map(entry => entry.url)))
    return entries.flat()
  })
  expect(cacheEntries.some(url => new URL(url).pathname === '/place-catalog-v1.json')).toBe(true)
  expect(cacheEntries.some((url) => new URL(url).pathname === '/kaohsiung-sizihwan.webp')).toBe(true)
  expect(cacheEntries.every(url => new URL(url).origin === new URL(page.url()).origin)).toBe(true)
  expect(cacheEntries.some(url => /\/invite\/|\/trips\/|synthetic-placeholder/u.test(url))).toBe(false)
  await context.setOffline(false)
  await page.goto('/guest')
  await expect(page.getByRole('status').filter({ hasText: '目前離線' })).toHaveCount(0)
  await expect(page.getByRole('list', { name: '本機景點收藏' })).toContainText('蓮池潭風景區')
})

test('更新先排除其他分頁，原分頁保留草稿及本機旅程，再清除過期資產', async ({ context, page }, info) => {
  test.setTimeout(90000)
  const output = process.env.TRIPSYNC_PWA_TEST_DIST
  if (!output) throw Error('缺少 PWA 測試建置目錄。')
  const workerPath = join(output, 'sw.js')
  const previous = await readFile(workerPath, 'utf8')
  await page.goto('/guest')
  await waitForOfflineReady(page)
  await createGuest(page, '更新後保留的旅程')
  await page.getByRole('button', { name: '新增景點', exact: true }).click()
  const draft = page.getByLabel('景點名稱', { exact: true })
  await draft.fill('尚未儲存的景點')
  const other = await context.newPage()
  await other.goto('/')
  const cacheName = await page.evaluate(async () => {
    const name = (await caches.keys()).find(key => key.startsWith('tripsync-precache'))
    if (!name) throw Error('找不到 TripSync 靜態快取')
    await (await caches.open(name)).put('/assets/deleted-pwa-test.js', new Response('old'))
    return name
  })
  try {
    // 只更改本機測試產物以觸發瀏覽器的真實更新生命週期。
    await writeFile(workerPath, previous + '\n/* PWA update fixture */\n')
    await page.evaluate(async () => (await navigator.serviceWorker.ready).update())
    const update = page.getByText('TripSync 新版本已準備好', { exact: true })
    await expect(update).toBeVisible({ timeout: 30000 })
    await expect(draft).toHaveValue('尚未儲存的景點')
    await update.click()
    const prepare = page.getByRole('button', { name: '準備更新', exact: true })
    await prepare.click()
    await expect(page.getByRole('status').filter({ hasText: '還有其他 TripSync 分頁或視窗' })).toBeVisible()
    await expect.poll(() => page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting)).toBe(true)
    await other.close()
    await prepare.click()
    const reload = page.getByRole('button', { name: '重新整理此分頁', exact: true })
    await expect(reload).toBeVisible({ timeout: 20000 })
    await reload.click()
    await expect(page.getByRole('status').filter({ hasText: '這個分頁仍有未儲存的修改' })).toBeVisible()
    await capture(page, info, 'update-draft')
    await expect(draft).toHaveValue('尚未儲存的景點')
    await expect.poll(() => page.evaluate(async name => {
      const old = await (await caches.open(name)).match('/assets/deleted-pwa-test.js')
      return !old && !(await navigator.serviceWorker.getRegistration())?.waiting
    }, cacheName), { timeout: 20000 }).toBe(true)
    await page.getByRole('button', { name: '取消', exact: true }).click()
    await Promise.all([page.waitForEvent('domcontentloaded'), reload.click()])
    await expect(page.getByRole('heading', { name: '更新後保留的旅程', exact: true })).toBeVisible()
    await expect(reload).toHaveCount(0)
  } finally {
    await writeFile(workerPath, previous)
  }
})

test('iOS Safari 安裝說明可展開，窄畫面離線提示不溢出', async ({ browser, baseURL }, info) => {
  const context = await browser.newContext({ ...devices['iPhone 15'], baseURL })
  try {
    const page = await context.newPage()
    await page.goto('/')
    await expect(page.getByRole('button', { name: '安裝 TripSync' })).toHaveCount(0)
    await page.getByText('如何加入主畫面', { exact: true }).click()
    await expect(page.getByText('在 Safari 點「分享」', { exact: false })).toBeVisible()
    await capture(page, info, 'ios-install-help')
    await waitForOfflineReady(page)
    await context.setOffline(true)
    await expect(page.getByRole('status').filter({ hasText: '目前離線' })).toBeVisible()
    for (const width of [320, 375, 390, 430, 768, 1024, 1280, 1440, 1920]) {
      await page.setViewportSize({ width, height: 844 })
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    }
    await page.setViewportSize({ width: 844, height: 390 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(844)
    await page.setViewportSize({ width: 320, height: 780 })
    await capture(page, info, 'offline-320')
  } finally {
    await context.close()
  }
})
