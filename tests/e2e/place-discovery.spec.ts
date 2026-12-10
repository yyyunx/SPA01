import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

async function createGuest(page: Page, destination: string) {
  await page.goto('/guest')
  await page.getByLabel('旅程名稱', { exact: true }).fill('訪客景點體驗')
  await page.getByLabel('目的地', { exact: true }).fill(destination)
  await page.getByLabel('開始日期', { exact: true }).fill('2026-12-04')
  await page.getByLabel('結束日期', { exact: true }).fill('2026-12-05')
  await page.getByRole('button', { name: '儲存旅程' }).click()
}

async function search(page: Page, name: string) {
  await page.getByLabel('景點名稱', { exact: true }).fill(name)
  await page.getByRole('button', { name: '搜尋', exact: true }).click()
}

test('高雄景點核對後帶入，清單與地圖詳情可查連結，重新整理保留', async ({ page }, info) => {
  await page.route('https://tiles.openfreemap.org/**', (route) => route.abort())
  await createGuest(page, '高雄')
  const add = page.getByRole('button', { name: '新增景點', exact: true })
  const save = page.getByRole('button', { name: '儲存景點', exact: true })
  const collection = page.getByRole('list', { name: '本機景點收藏' })
  const listSwitch = page.getByRole('button', { name: '景點清單', exact: true })

  for (const [query, result, address] of [
    ['蓮池潭', '蓮池潭風景區', '高雄市左營區蓮潭路'],
    ['駁二藝術特區', '駁二藝術特區', '高雄市鹽埕區大勇路1號'],
  ]) {
    await add.click()
    await search(page, query)
    const candidate = page.getByRole('list', { name: '景點搜尋候選' }).getByRole('listitem')
      .filter({ has: page.getByText(result, { exact: true }) })
    await expect(candidate).toContainText(address)
    expect((await candidate.getByRole('button', { name: '在地圖預覽' }).boundingBox())?.height)
      .toBeGreaterThanOrEqual(44)
    await expect(collection.getByRole('heading', { name: result })).toHaveCount(0)
    if (query === '蓮池潭' && process.env.TRIPSYNC_CAPTURE === '1') {
      await page.evaluate(() => window.scrollTo(0, 0))
      await page.screenshot({ path: `.scratch/v11-search-${info.project.name}.png` })
    }
    await candidate.getByRole('button', { name: '在地圖預覽' }).click()
    const map = page.getByRole('region', { name: '景點地圖', exact: true })
    await expect(map.getByText('底圖暫時無法顯示', { exact: false })).toBeVisible()
    if (await listSwitch.isVisible()) await listSwitch.click()
    await candidate.getByRole('button', { name: '使用此景點' }).click()
    await expect(page.getByLabel('地址（選填）', { exact: true })).toHaveValue(address)
    await save.click()
    const card = collection.getByRole('listitem').filter({ hasText: result })
    await expect(card).toContainText('營業時間待確認')
    const maps = new URL('https://www.google.com/maps/search/')
    maps.searchParams.set('api', '1')
    maps.searchParams.set('query', [result, address].join(','))
    await expect(card.getByRole('link', { name: '在 Google Maps 搜尋' }))
      .toHaveAttribute('href', maps.href)
    await expect(card.getByRole('link', { name: '座標定位（備援）' })).toBeVisible()
    await card.getByRole('button', { name: '地圖定位', exact: true }).click()
    const detail = page.getByRole('article', { name: '地圖景點詳情' })
    await expect(detail).toContainText(address)
    await expect(detail.getByRole('link', { name: '在 Google Maps 搜尋' }))
      .toHaveAttribute('href', maps.href)
    if (await listSwitch.isVisible()) {
      await expect(collection).toBeHidden()
      await listSwitch.click()
    } else {
      await expect(collection).toBeVisible()
    }
  }
  await expect(page.getByText('已儲存於此分頁。')).toBeVisible()
  await page.reload()
  await expect(collection.getByRole('listitem')).toHaveCount(2)
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false)
  if (process.env.TRIPSYNC_CAPTURE === '1') {
    await page.screenshot({ path: `.scratch/v11-after-${info.project.name}.png` })
  }
})

test('同名候選分開展示，無結果或索引中斷可以保留草稿手動新增', async ({ page }) => {
  await page.route('https://tiles.openfreemap.org/**', (route) => route.abort())
  await createGuest(page, '屏東')
  const add = page.getByRole('button', { name: '新增景點', exact: true })
  const collection = page.getByRole('list', { name: '本機景點收藏' })
  await add.click()
  await search(page, '大津瀑布')
  const matches = page.getByRole('list', { name: '景點搜尋候選' }).getByRole('listitem')
    .filter({ has: page.getByText('大津瀑布', { exact: true }) })
  await expect(matches).toHaveCount(2)
  await expect(matches.filter({ hasText: '泰和路1號' })).toHaveCount(1)
  await expect(matches.filter({ hasText: '縣道185線' })).toHaveCount(1)
  await expect(collection.getByRole('listitem')).toHaveCount(0)
  await search(page, '此景點不存在QZ918')
  await expect(page.getByText('找不到符合的景點，你仍可手動新增。')).toBeVisible()
  await expect(page.getByRole('link', { name: '在 OpenStreetMap 搜尋' }))
    .toHaveAttribute('href', /^https:\/\/www\.openstreetmap\.org\/search\?query=/u)
  await page.getByRole('button', { name: '手動填寫' }).click()
  await page.getByLabel('地址（選填）', { exact: true }).fill('僅測試文字地址')
  await page.getByRole('button', { name: '儲存景點', exact: true }).click()
  const card = collection.getByRole('listitem').filter({ hasText: '此景點不存在QZ918' })
  await expect(card).toContainText('找不到已確認的景點連結')
  await expect(card.getByRole('link', { name: '在 Google Maps 搜尋', exact: true })).toBeVisible()
  await expect(card.getByRole('button', { name: '地圖定位', exact: true })).toHaveCount(0)
  await page.route('**/place-catalog-v1.json', (route) => route.abort())
  await page.reload()
  await add.click()
  await search(page, '新建手動收藏')
  await expect(page.getByText('景點搜尋暫時無法使用，你仍可手動新增。')).toBeVisible()
  await expect(page.getByLabel('景點名稱', { exact: true })).toHaveValue('新建手動收藏')
  await page.getByRole('button', { name: '儲存景點', exact: true }).click()
  await expect(collection.getByRole('listitem')).toHaveCount(2)
})
