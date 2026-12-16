import { expect, test } from '@playwright/test'
import { createAccount, loginAs } from './account-fixture'

test('旅伴可以回報下雨並預覽固定活動保留及移時差異', async ({
  browser,
  page,
  request,
}, testInfo) => {
  test.setTimeout(65000)
  const account = await createAccount(request)
  await page.route('https://tiles.openfreemap.org/**', (route) => route.abort())
  await page.goto('/trips')
  await loginAs(page, account)
  await page.getByRole('button', { name: '建立旅程', exact: true }).click()
  await page.getByLabel('旅程名稱', { exact: true }).fill('行程救援驗收')
  await page.getByLabel('目的地', { exact: true }).fill('台南')
  await page.getByLabel('開始日期', { exact: true }).fill('2026-12-04')
  await page.getByLabel('結束日期', { exact: true }).fill('2026-12-04')
  await page.getByRole('button', { name: '儲存旅程', exact: true }).click()
  await expect(page.getByRole('heading', { name: '行程救援驗收' })).toBeVisible({
    timeout: 15000,
  })
  await page.evaluate(
    async ({ tripId, day }) => {
      const firebasePath = '/src/lib/firebase.ts'
      const dbPath = '/src/lib/firestore.ts'
      const placePath = '/src/places/place-store.ts'
      const dayPath = '/src/scheduling/day-store.ts'
      const { getFirebaseServices } = (await import(
        firebasePath
      )) as typeof import('../../src/lib/firebase')
      const { getTripFirestore } = (await import(
        dbPath
      )) as typeof import('../../src/lib/firestore')
      const { savePlace } = (await import(
        placePath
      )) as typeof import('../../src/places/place-store')
      const { newDay, saveDay } = (await import(
        dayPath
      )) as typeof import('../../src/scheduling/day-store')
      const uid = getFirebaseServices().auth.currentUser?.uid
      if (!uid) throw new Error('尚未登入驗收帳號。')
      const db = getTripFirestore()
      const location = { lat: 23, lng: 120 }
      await savePlace(db, tripId, uid, 'park', {
        name: '戶外公園',
        location,
        hours: { mon: null, tue: null, wed: null, thu: null, fri: null, sat: null, sun: null },
        category: 'nature',
        notes: '',
        sourceUrl: '',
        stayMinutes: 30,
      })
      await saveDay(db, tripId, day, 'Asia/Taipei', 0, {
        ...newDay(),
        items: [
          {
            id: 'park-visit',
            name: '戶外公園',
            kind: 'visit',
            placeId: 'park',
            start: 600,
            minutes: 30,
            opening: null,
            location,
          },
          {
            id: 'reserved',
            name: '已訂餐廳',
            kind: 'fixed',
            placeId: null,
            start: 720,
            minutes: 30,
            opening: null,
            location,
          },
        ],
      })
    },
    {
      tripId: new URL(page.url()).pathname.split('/').at(-1)!,
      day: Math.floor(Date.UTC(2026, 11, 4) / 86400000),
    },
  )
  await page.getByRole('button', { name: '每日行程', exact: true }).click()
  await page.getByRole('button', { name: '行程救援', exact: true }).click({ timeout: 8000 })
  const rescue = page.getByRole('region', { name: '行程救援', exact: true })
  await page.context().grantPermissions(['geolocation'])
  await page.context().setGeolocation({ latitude: 23, longitude: 120 })
  await rescue.getByText('進階設定', { exact: true }).click()
  await rescue.getByLabel('目前時間', { exact: true }).fill('09:00')
  await rescue.getByRole('button', { name: '使用裝置定位' }).click()
  await expect(rescue.getByText('已取得裝置位置。', { exact: true })).toBeVisible()
  await rescue.getByRole('radio', { name: '突然下雨', exact: true }).check()
  await rescue.getByRole('group', { name: '受影響景點', exact: true })
    .getByRole('checkbox', { name: '戶外公園', exact: true }).check()
  await rescue.getByLabel('雨勢影響至', { exact: true }).fill('11:00')
  await rescue.getByRole('button', { name: '重新規劃行程', exact: true }).click()
  await expect(rescue.getByText('已產生剩餘行程草稿。')).toBeVisible()
  await rescue.getByText('景點變動與原因', { exact: true }).click()
  const changes = rescue.getByRole('list', { name: '救援差異' })
  await expect(changes.getByRole('listitem').filter({ hasText: '戶外公園' })).toContainText(
    '10:00 → 11:00',
  )
  await expect(
    rescue
      .getByRole('list', { name: '調整後行程' })
      .getByRole('listitem')
      .filter({ hasText: '已訂餐廳' }),
  ).toContainText('12:00')
  await expect(
    page
      .getByRole('list', { name: '當日時間軸' })
      .getByRole('listitem')
      .filter({ hasText: '戶外公園' }),
  ).toContainText('10:00')
  for (const kind of ['closure', 'cancel']) {
    await rescue.getByRole('radio', { name: kind === 'closure' ? '臨時休館' : '取消可調整項目', exact: true }).check()
    await rescue.getByRole('button', { name: '重新規劃行程', exact: true }).click()
    await rescue.getByText('景點變動與原因', { exact: true }).click()
    await expect(changes.getByRole('listitem').filter({ hasText: '戶外公園' })).toContainText(
      '移除',
    )
  }
  await rescue.getByRole('radio', { name: '交通時間增加', exact: true }).check()
  await rescue.getByLabel('延誤路段終點', { exact: true }).selectOption('park-visit')
  await rescue.getByLabel('更新後交通分鐘', { exact: true }).fill('40')
  await rescue.getByRole('button', { name: '重新規劃行程', exact: true }).click()
  await expect(
    rescue
      .getByRole('list', { name: '調整後行程' })
      .getByRole('listitem')
      .filter({ hasText: '戶外公園' }),
  ).toContainText('手動交通 40 分鐘')
  await rescue.getByRole('radio', { name: '行程延誤', exact: true }).check()
  await rescue.getByLabel('延誤分鐘數', { exact: true }).fill('30')
  await rescue.getByRole('button', { name: '重新規劃行程', exact: true }).click()
  await expect(rescue.getByText(/重排起點 09:30/u)).toBeVisible()
  await rescue.getByRole('radio', { name: '提前結束', exact: true }).check()
  await rescue.getByLabel('目前時間', { exact: true }).fill('10:10')
  await rescue.getByLabel('實際結束時間', { exact: true }).fill('10:05')
  await rescue.getByRole('button', { name: '重新規劃行程', exact: true }).click()
  await expect(rescue.getByText(/重排起點 10:05/u)).toBeVisible()
  await expect(rescue.getByText(/保留已過與進行中活動 · 戶外公園/u)).toBeVisible()
  const otherBrowser = await browser.newContext({ viewport: page.viewportSize() ?? undefined })
  try {
    const peer = await otherBrowser.newPage()
    await peer.route('https://tiles.openfreemap.org/**', (route) => route.abort())
    await peer.goto(page.url())
    await loginAs(peer, account)
    await peer.getByRole('button', { name: '景點收藏', exact: true }).click()
    await peer
      .getByRole('list', { name: '已收藏景點' })
      .getByRole('button', { name: '投一票', exact: true })
      .click()
    await expect(peer.getByRole('button', { name: '撤回投票', exact: true })).toBeVisible()
    await rescue.getByRole('button', { name: '套用新行程', exact: true }).click()
    await expect(rescue.getByText(/排程輸入有新版/u)).toBeVisible()
    await peer.getByRole('button', { name: '每日行程', exact: true }).click()
    await expect(
      peer
        .getByRole('list', { name: '當日時間軸' })
        .getByRole('listitem')
        .filter({ hasText: '戶外公園' }),
    ).toContainText('10:00')
    await rescue.getByRole('button', { name: '重新讀取救援輸入', exact: true }).click()
    await rescue.getByText('進階設定', { exact: true }).click()
    await rescue.getByLabel('目前時間', { exact: true }).fill('10:10')
    await rescue.getByLabel('實際結束時間', { exact: true }).fill('10:05')
    await rescue.getByRole('button', { name: '重新規劃行程', exact: true }).click()
    await expect(rescue.getByText(/重排起點 10:05/u)).toBeVisible()
    await rescue
      .getByRole('button', { name: '套用新行程', exact: true })
      .click({ timeout: 8000 })
    await expect(page.getByText('已套用救援行程。', { exact: true })).toBeVisible()
    await expect(
      page
        .getByRole('list', { name: '當日時間軸' })
        .getByRole('listitem')
        .filter({ hasText: '已訂餐廳' }),
    ).toContainText('12:00')
    await page.getByRole('button', { name: '救援歷史', exact: true }).click()
    await expect(
      page.getByRole('list', { name: '救援歷史紀錄' }).getByText('提前結束', { exact: true }),
    ).toBeVisible()
    await peer.getByRole('button', { name: '救援歷史', exact: true }).click()
    await expect(
      peer.getByRole('list', { name: '救援歷史紀錄' }).getByText('提前結束', { exact: true }),
    ).toBeVisible()
    await expect(
      page.getByRole('list', { name: '救援歷史紀錄' }).getByRole('heading'),
    ).toHaveCount(1)
    await page.getByRole('button', { name: '行程救援', exact: true }).click()
    await rescue.getByText('進階設定', { exact: true }).click()
    await rescue.getByLabel('目前時間', { exact: true }).fill('10:10')
    await expect(rescue.locator('dl').first().getByText('無', { exact: true })).toBeVisible()
    await rescue.getByLabel('延誤分鐘數', { exact: true }).fill('10')
    await rescue.getByRole('button', { name: '重新規劃行程', exact: true }).click()
    await expect(rescue.getByText(/重排起點 10:20/u)).toBeVisible()
    await page.screenshot({
      path: '.scratch/t20-' + testInfo.project.name + '.png',
      fullPage: true,
    })
    await rescue.getByRole('button', { name: '套用新行程', exact: true }).click()
    await expect(page.getByText('已套用救援行程。', { exact: true })).toBeVisible()
    await expect(
      page.getByRole('list', { name: '救援歷史紀錄' }).getByRole('heading'),
    ).toHaveCount(2)
  } finally {
    await otherBrowser.close()
  }
})
