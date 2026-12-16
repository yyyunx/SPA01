import { expect, test } from '@playwright/test'
import type { APIRequestContext, Page } from '@playwright/test'
import { createAccount, loginAs } from './account-fixture'

const provider = 'https://tiles.openfreemap.org/**'

async function createTrip(page: Page, request: APIRequestContext) {
  const account = await createAccount(request)
  await page.goto('/trips')
  await loginAs(page, account)
  await page.getByRole('button', { name: '建立旅程', exact: true }).click()
  await page.getByLabel('旅程名稱', { exact: true }).fill('每日地圖驗收')
  await page.getByLabel('目的地', { exact: true }).fill('台南')
  await page.getByLabel('開始日期', { exact: true }).fill('2026-12-04')
  await page.getByLabel('結束日期', { exact: true }).fill('2026-12-05')
  await page.getByRole('button', { name: '儲存旅程', exact: true }).click()
  await expect(page.getByRole('heading', { name: '每日地圖驗收' })).toBeVisible({
    timeout: 25000,
  })
}

async function addPlace(page: Page, name: string, latitude: string, longitude: string) {
  await page.getByRole('button', { name: '新增景點', exact: true }).click()
  await page.getByLabel('景點名稱', { exact: true }).fill(name)
  await page.getByText('更多設定（選填）', { exact: true }).click()
  await page.getByText('手動輸入座標', { exact: true }).click()
  await page.getByLabel('緯度', { exact: true }).fill(latitude)
  await page.getByLabel('經度', { exact: true }).fill(longitude)
  await page.getByRole('button', { name: '套用座標', exact: true }).click()
  await page.getByRole('button', { name: '儲存景點', exact: true }).click()
  await expect(
    page.getByRole('list', { name: '已收藏景點' }).getByText(name, { exact: true }),
  ).toBeVisible()
}

async function saveStops(page: Page, ...names: string[]) {
  await page.getByRole('button', { name: '編輯當日行程', exact: true }).click()
  for (const name of names) {
    await page.getByLabel('選擇收藏景點').selectOption({ label: name })
    await page.getByRole('button', { name: '加入時間軸', exact: true }).click()
  }
  await page.getByRole('button', { name: '儲存共用行程', exact: true }).click()
  await expect(page.getByText('已儲存共用行程。')).toBeVisible()
}

test('時間軸與編號地標雙向定位，切日僅顯示當日行程', async ({ page, request, isMobile }) => {
  test.setTimeout(65000)
  if (!isMobile) await page.setViewportSize({ width: 1024, height: 780 })
  if (!process.env.TRIPSYNC_REAL_MAP) {
    await page.route(provider, (route) =>
      route.fulfill({
        json: {
          version: 8,
          sources: {},
          layers: [
            { id: 'background', type: 'background', paint: { 'background-color': '#f1efe6' } },
          ],
        },
        headers: { 'access-control-allow-origin': '*' },
      }),
    )
  }
  await createTrip(page, request)
  await page.getByRole('button', { name: '景點收藏', exact: true }).click()
  await addPlace(page, '孔廟', '22.99053', '120.20479')
  await addPlace(page, '赤崁樓', '22.99743', '120.20232')
  await page.getByRole('button', { name: '每日行程', exact: true }).click()
  await saveStops(page, '孔廟', '赤崁樓')

  const timeline = page.getByRole('list', { name: '當日時間軸' })
  const map = page.getByRole('region', { name: '當日行程地圖' })
  if (!isMobile) {
    await expect(timeline).toBeVisible()
    await expect(map).toBeVisible()
  }
  await expect(timeline.getByText(/估算交通.*直線/u)).toBeVisible()
  await timeline.getByRole('button', { name: '在地圖定位孔廟' }).click()
  const markers = map.getByRole('group', { name: '地圖標記' })
  const first = markers.getByRole('button', { name: '第 1 站 孔廟' })
  await expect(first).toBeFocused({ timeout: 18000 })
  await expect(map.getByText('順序示意', { exact: true })).toBeVisible()
  if (!isMobile) {
    await page.getByRole('button', { name: '編輯當日行程', exact: true }).click()
    await page.getByLabel('更多操作（孔廟）', { exact: true }).click()
    const minutes = page.getByLabel('孔廟的停留分鐘', { exact: true })
    await minutes.fill('41')
    await expect(minutes).toBeFocused()
    const timelineBox = await timeline.boundingBox()
    const mapBox = await map.boundingBox()
    expect(timelineBox && mapBox && mapBox.x < timelineBox.x).toBe(true)
    await page.getByRole('button', { name: '取消草稿', exact: true }).click()
  }
  await markers.getByRole('button', { name: '第 2 站 赤崁樓' }).click()
  await expect(timeline.getByRole('button', { name: '在地圖定位赤崁樓' })).toBeFocused()

  await page.getByRole('button', { name: '12月5日', exact: true }).click()
  await expect(page.getByText('這天還沒有行程項目。')).toBeVisible()
  await expect(page.getByRole('button', { name: '第 1 站 孔廟' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: '赤崁樓' })).toHaveCount(0)
})

test('底圖故障時以位置清單定位時間軸，並提供重試', async ({ page, request, isMobile }) => {
  test.setTimeout(55000)
  await page.route(provider, (route) => route.abort())
  await createTrip(page, request)
  await page.getByRole('button', { name: '景點收藏', exact: true }).click()
  await addPlace(page, '台南公園', '23.00364', '120.21009')
  await page.getByRole('button', { name: '每日行程', exact: true }).click()
  await saveStops(page, '台南公園')

  if (isMobile) await page.getByRole('button', { name: '地圖', exact: true }).click()
  const map = page.getByRole('region', { name: '當日行程地圖' })
  await expect(map.getByText('底圖暫時無法顯示', { exact: false })).toBeVisible()
  await expect(map.getByRole('button', { name: '重新載入地圖' })).toBeVisible()
  const locations = map.getByRole('list', { name: '當日位置清單' })
  await locations.getByRole('button', { name: '第 1 站 台南公園' }).click()
  const timeline = page.getByRole('list', { name: '當日時間軸' })
  await expect(timeline.getByRole('button', { name: '在地圖定位台南公園' })).toBeFocused()
})

test('地圖元件載入失敗仍保留旅程與當日位置清單', async ({ page, request, isMobile }) => {
  test.setTimeout(55000)
  await page.route('**/src/places/PlacesMap.tsx*', (route) => route.abort())
  await createTrip(page, request)
  await page.getByRole('button', { name: '景點收藏', exact: true }).click()
  await addPlace(page, '台南公園', '23.00364', '120.21009')
  await page.getByRole('button', { name: '每日行程', exact: true }).click()
  await saveStops(page, '台南公園')
  if (isMobile) await page.getByRole('button', { name: '地圖', exact: true }).click()
  await expect(page.getByRole('heading', { name: '每日地圖驗收' })).toBeVisible()
  const locations = page.getByRole('list', { name: '當日位置清單' })
  await locations.getByRole('button', { name: '第 1 站 台南公園' }).click({ timeout: 8000 })
  await expect(page.getByRole('button', { name: '在地圖定位台南公園' })).toBeFocused()
})

test('地圖載入後的圖磚失敗也會保留位置清單', async ({ page, request, isMobile }) => {
  test.setTimeout(55000)
  const tile = 'https://tiles.openfreemap.org/tripsync-test/**'
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP49OHZfwAJaAPIxGmQYgAAAABJRU5ErkJggg==',
    'base64',
  )
  let failTiles = false
  await page.route('https://tiles.openfreemap.org/styles/positron', (route) =>
    route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: {
        version: 8,
        sources: {
          background: {
            type: 'raster',
            tiles: [tile.replace('**', '{z}/{x}/{y}.png')],
            tileSize: 256,
          },
        },
        layers: [{ id: 'background', type: 'raster', source: 'background' }],
      },
    }),
  )
  await page.route(tile, (route) =>
    failTiles
      ? route.abort()
      : route.fulfill({
          contentType: 'image/png',
          body: png,
          headers: { 'access-control-allow-origin': '*', 'cache-control': 'no-store' },
        }),
  )
  await createTrip(page, request)
  await page.getByRole('button', { name: '景點收藏', exact: true }).click()
  await addPlace(page, '台南公園', '23.00364', '120.21009')
  await page.getByRole('button', { name: '每日行程', exact: true }).click()
  await saveStops(page, '台南公園')
  if (isMobile) await page.getByRole('button', { name: '地圖', exact: true }).click()
  const map = page.getByRole('region', { name: '當日行程地圖' })
  const markers = map.getByRole('group', { name: '地圖標記' })
  await expect(markers.getByRole('button', { name: '第 1 站 台南公園' })).toBeVisible({
    timeout: 15000,
  })
  await expect(map.getByText('部分地圖資料載入失敗。')).toHaveCount(0)
  failTiles = true
  await markers.getByRole('button', { name: '放大地圖', exact: true }).click()
  await expect(map.getByText('部分地圖資料載入失敗。')).toBeVisible()
  await map
    .getByRole('list', { name: '當日位置清單' })
    .getByRole('button', { name: '第 1 站 台南公園' })
    .click({ timeout: 8000 })
  await expect(page.getByRole('button', { name: '在地圖定位台南公園' })).toBeFocused()
})
