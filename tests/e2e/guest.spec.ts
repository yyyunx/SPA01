import { expect, test as base } from '@playwright/test'
import type { Page } from '@playwright/test'

async function fillTripForm(page: Page, name: string) {
  await page.getByLabel('旅程名稱', { exact: true }).fill(name)
  await page.getByLabel('目的地', { exact: true }).fill('台南')
  await page.getByLabel('開始日期', { exact: true }).fill('2026-12-04')
  await page.getByLabel('結束日期', { exact: true }).fill('2026-12-05')
  await page.getByRole('button', { name: '儲存旅程', exact: true }).click()
}

const test = base.extend<{ firebaseRequests: void }>({
  firebaseRequests: [
    async ({ context }, use) => {
      const requests: string[] = []
      context.on('request', (request) => {
        if (
          /firestore\.googleapis|identitytoolkit|securetoken|127\.0\.0\.1:(8080|9099)/u.test(
            request.url(),
          )
        )
          requests.push(new URL(request.url()).origin)
      })
      await use(undefined)
      expect(requests).toEqual([])
    },
    { auto: true },
  ],
})

test('已載入的本機入口可在離線時建立自己的旅程', async ({ page, context }) => {
  await page.goto('/guest')
  await expect(page.getByLabel('旅程名稱', { exact: true })).toBeVisible()
  await context.setOffline(true)
  await fillTripForm(page, '離線自己的旅程')
  await expect(page.getByRole('heading', { name: '離線自己的旅程', exact: true })).toBeVisible()
})

test('有未儲存的景點與行程時，取消離開保留目前編輯', async ({ page }) => {
  await page.goto('/guest')
  await fillTripForm(page, '草稿保護驗收')
  const home = page.getByRole('banner').getByRole('link', { name: 'TripSync 首頁' })
  async function stayOnPage() {
    const pending = page.waitForEvent('dialog')
    const leaving = home.click()
    const dialog = await pending
    expect(dialog.type()).toBe('confirm')
    expect(dialog.message()).toContain('修改尚未儲存')
    await dialog.dismiss()
    await leaving
    await expect(page).toHaveURL(/\/guest$/u)
  }
  await page.getByRole('button', { name: '新增景點', exact: true }).click()
  const placeName = page.getByLabel('景點名稱', { exact: true })
  await placeName.fill('尚未加入的展館')
  await stayOnPage()
  await expect(placeName).toHaveValue('尚未加入的展館')
  await page.getByRole('button', { name: '取消', exact: true }).click()
  await page.getByRole('button', { name: '每日行程', exact: true }).click()
  await page.getByRole('button', { name: '編輯本機行程', exact: true }).click()
  await page.getByText('新增固定活動', { exact: true }).click()
  await page.getByLabel('固定活動名稱').fill('保留測試活動')
  await page.getByRole('button', { name: '加入固定活動', exact: true }).click()
  await stayOnPage()
  const pending = page.waitForEvent('dialog')
  await page.evaluate(() => { window.setTimeout(() => window.location.reload(), 0) })
  const dialog = await pending
  expect(dialog.type()).toBe('beforeunload')
  await dialog.dismiss()
  await expect(page.getByText('保留測試活動', { exact: true })).toBeVisible()
})

test('無法辨識本機資料時明確告知並保留來源，不重設為空白旅程', async ({ page }) => {
  await page.goto('/guest')
  await page.evaluate(() => sessionStorage.setItem('tripsync-custom-guest-v1', '{損壞來源'))
  await page.reload()
  await expect(page.getByRole('alert')).toContainText('原資料尚未覆寫或刪除')
  await page.getByRole('button', { name: '重新讀取本機旅程', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: '本機旅程暫時無法開啟', exact: true }),
  ).toBeVisible()
  expect(await page.evaluate(() => sessionStorage.getItem('tripsync-custom-guest-v1'))).toBe(
    '{損壞來源',
  )
})

test('自己的景點可排程並拖曳排序，儲存後重新整理保留', async ({ page }, info) => {
  await page.goto('/guest')
  await fillTripForm(page, '自己的排程')
  const add = page.getByRole('button', { name: '新增景點', exact: true })
  await expect(add).toBeVisible()
  for (const name of ['我選的展館', '我選的公園']) {
    await add.click()
    await page.getByLabel('景點名稱', { exact: true }).fill(name)
    await page.getByText('更多設定（選填）', { exact: true }).click()
    await page.getByText('手動輸入座標', { exact: true }).click()
    await page.getByLabel('緯度', { exact: true }).fill('23')
    await page.getByLabel('經度', { exact: true }).fill('120')
    await page.getByRole('button', { name: '套用座標', exact: true }).click()
    await page.getByRole('button', { name: '儲存景點', exact: true }).click()
  }
  const places = page.getByRole('list', { name: '本機景點收藏' })
  await places
    .getByRole('listitem')
    .filter({ hasText: '我選的展館' })
    .getByRole('link', { name: '編輯景點', exact: true })
    .click()
  await expect(page).toHaveURL(/\/guest\/places\/[^/]+\/edit$/u)
  await expect(page.getByRole('heading', { name: '編輯景點', level: 1 })).toBeFocused()
  await expect(places).toBeHidden()
  await page.getByText('更多設定（選填）', { exact: true }).click()
  await page.getByRole('checkbox', { name: '記下本人偏好', exact: true }).check()
  await page.getByRole('button', { name: '儲存景點', exact: true }).click()
  await expect(page).toHaveURL(/\/guest$/u)
  await page.getByRole('button', { name: '每日行程', exact: true }).click()
  await page.getByRole('button', { name: '智慧排程', exact: true }).click()
  await expect(page.getByRole('region', { name: '團體公平性' })).toContainText('100%')
  await page.getByText('偏好滿足率與資料存取', { exact: true }).click()
  await expect(
    page.getByText('此為本機偏好紀錄，不受 Firebase 成員角色或資料庫規則保護。', { exact: true }),
  ).toBeVisible()
  await expect(
    page.getByText('這天還沒有行程，加入收藏或固定活動開始規劃。', { exact: true }),
  ).toBeVisible()
  await page.getByRole('button', { name: '套用本機草稿', exact: true }).click()
  const timeline = page.getByRole('list', { name: '本機當日時間軸' })
  await expect(timeline.getByRole('heading', { name: '我選的展館', exact: true })).toBeVisible()
  await expect(timeline.getByRole('heading', { name: '我選的公園', exact: true })).toBeVisible()
  const names = await timeline.getByRole('heading').allTextContents()
  expect(names).toHaveLength(2)
  await expect(timeline).not.toContainText('等待 0 分鐘')
  await page.getByRole('button', { name: '編輯本機行程', exact: true }).click()
  const handle = page.getByRole('button', { name: `拖曳排序${names[0]}`, exact: true })
  const targetRow = page.locator('[data-order-item]').nth(1)
  // 先將兩站移離畫面邊緣，這裡驗證固定座標的相鄰拖曳。
  await targetRow.evaluate((row) =>
    row.closest('ol')?.scrollIntoView({ block: 'center', behavior: 'instant' }),
  )
  await handle.scrollIntoViewIfNeeded()
  const start = (await handle.boundingBox())!
  const target = (await targetRow.boundingBox())!
  const x = start.x + start.width / 2
  const y = start.y + start.height / 2
  const endY = target.y + target.height / 2
  if (info.project.use.hasTouch) {
    const touch = await page.context().newCDPSession(page)
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
    await expect(page.locator('[data-order-item]').first()).toHaveAttribute('data-order-target', 'true')
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: endY }] })
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await touch.detach()
  } else {
    expect(endY).toBeLessThan(page.viewportSize()!.height - 64)
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x, endY, { steps: 8 })
    await expect(targetRow).toHaveAttribute('data-order-target', 'true')
    await page.mouse.up()
  }
  await expect(page.locator('[data-order-item]').first().getByText(names[1], { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '儲存本機行程', exact: true }).click()
  await page.reload()
  await page.getByRole('button', { name: '每日行程', exact: true }).click()
  await expect(timeline.getByRole('heading')).toHaveText([names[1], names[0]])
})

test('從首頁建立空白自訂旅程，重新整理保留，虛構示範重設不影響自己的資料', async ({ page }) => {
  await page.goto('/')
  const start = page.getByRole('link', { name: '建立自己的本機旅程', exact: true })
  await expect(start).toBeVisible()
  await start.click()
  await fillTripForm(page, '自己的台南週末')
  await expect(page.getByRole('heading', { name: '自己的台南週末', exact: true })).toBeVisible()
  await expect(
    page.getByText('資料僅儲存在此分頁', { exact: true }),
  ).toBeVisible()
  await expect(
    page.getByText('尚未收藏景點，先加入自己想去的地方。', { exact: true }),
  ).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: '自己的台南週末', exact: true })).toBeVisible()
  await page.goto('/demo')
  await page.getByText('示範說明', { exact: true }).click()
  await page.getByRole('button', { name: '重設虛構示範', exact: true }).click()
  await page.getByRole('button', { name: '確認重設示範', exact: true }).click()
  await expect(page.getByText('虛構示範已重設。', { exact: true })).toBeVisible()
  await page.goto('/guest')
  await expect(page.getByRole('heading', { name: '自己的台南週末', exact: true })).toBeVisible()
})

test('持久來源版本較新時拒絕儲存，保留手動草稿並要求核對', async ({ page }) => {
  await page.goto('/guest')
  await fillTripForm(page, '本機版本驗收')
  await page.getByRole('button', { name: '每日行程', exact: true }).click()
  await page.getByRole('button', { name: '編輯本機行程', exact: true }).click()
  await page.getByText('新增固定活動', { exact: true }).click()
  await page.getByLabel('固定活動名稱', { exact: true }).fill('草稿集合')
  await page.getByLabel('固定開始時間', { exact: true }).fill('10:30')
  await page.getByRole('button', { name: '加入固定活動', exact: true }).click()
  await page.evaluate(async () => {
    const path = '/src/guest/guest-store.ts'
    const { readGuestTrip, saveGuestTrip } = (await import(
      /* @vite-ignore */ path
    )) as typeof import('../../src/guest/guest-store')
    const current = readGuestTrip()!
    saveGuestTrip(current.localId, current.revision, {
      ...current,
      settings: { ...current.settings, description: '另一個操作已更新輸入' },
    })
  })
  await page.getByRole('button', { name: '儲存本機行程', exact: true }).click()
  await expect(page.getByRole('alert').filter({ hasText: '本機旅程已有新版' })).toBeVisible()
  await expect(page.getByLabel('草稿集合的開始時間', { exact: true })).toHaveValue('10:30')
  await expect(page.getByRole('button', { name: '儲存本機行程', exact: true })).toBeDisabled()
})

test('收藏超過二十個時可選取本次候選，同一候選集用於多目標及四法比較', async ({ page }) => {
  await page.goto('/guest')
  await fillTripForm(page, '大型本機收藏')
  await page.evaluate(async () => {
    const storePath = '/src/guest/guest-store.ts'
    const modelPath = '/src/guest/guest-trip.ts'
    const editorPath = '/src/places/PlaceEditor.tsx'
    const { readGuestTrip, saveGuestTrip } = (await import(
      /* @vite-ignore */ storePath
    )) as typeof import('../../src/guest/guest-store')
    const { upsertGuestPlace, setGuestVote } = (await import(
      /* @vite-ignore */ modelPath
    )) as typeof import('../../src/guest/guest-trip')
    const { placeValues, draftPlace } = (await import(
      /* @vite-ignore */ editorPath
    )) as typeof import('../../src/places/PlaceEditor')
    let trip = readGuestTrip()!
    const revision = trip.revision
    for (let index = 0; index < 21; index++)
      trip = upsertGuestPlace(
        trip,
        'p' + index,
        placeValues(draftPlace({ name: `自訂景點 ${index}`, location: { lat: 23, lng: 120 } })),
      )
    trip = setGuestVote(trip, 'p0', true)
    const place = trip.places.find(({ id }) => id === 'p0')!
    trip.days[0] = {
      ...trip.days[0],
      revision: 1,
      draft: {
        ...trip.days[0].draft,
        items: [
          {
            id: 'p0-saved',
            kind: 'visit',
            placeId: 'p0',
            name: place.name,
            location: place.location,
            minutes: 30,
            opening: null,
            start: 600,
          },
        ],
      },
    }
    saveGuestTrip(trip.localId, revision, trip)
  })
  await page.reload()
  await page.getByRole('button', { name: '每日行程', exact: true }).click()
  await page.getByText('調整排程候選', { exact: false }).click()
  const candidates = page.getByRole('group', { name: '本次排程候選 20／20', exact: true })
  await expect(candidates).toBeVisible()
  await expect(candidates.getByRole('checkbox', { checked: true })).toHaveCount(20)
  await candidates.getByRole('checkbox', { name: '自訂景點 0', exact: true }).uncheck()
  await page.getByRole('button', { name: '智慧排程', exact: true }).click()
  const proposal = page.getByRole('region', { name: '本機智慧草稿', exact: true })
  await expect(proposal.getByRole('region', { name: '團體公平性' })).toBeVisible()
  await expect(proposal.getByRole('region', { name: '行程前後比較' })).toContainText(
    '保留票數1 → 0（-1）',
  )
  await proposal.getByText('四法比較與方法說明', { exact: true }).click()
  await expect(
    proposal.getByRole('region', { name: '四法同輸入比較', exact: true }),
  ).toBeVisible()
})
