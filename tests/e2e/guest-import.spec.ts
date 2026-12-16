import { expect, test } from '@playwright/test'
import { createAccount, loginAs } from './account-fixture'
import type { Page } from '@playwright/test'

async function seedLocalJourney(page: Page, name: string) {
  await page.goto('/guest')
  await page.evaluate(async (name) => {
    const path = '/src/guest/guest-store.ts'
    const { storeNewGuestTrip } = (await import(
      /* @vite-ignore */ path
    )) as typeof import('../../src/guest/guest-store')
    const day = Date.UTC(2026, 11, 4) / 86400000
    storeNewGuestTrip({
      name,
      destination: '台南',
      startDay: day,
      endDay: day,
      timeZone: 'Asia/Taipei',
      coverUrl: '',
      description: '',
    })
  }, name)
}

test('伺服器已發布但回應遺失時，暫停不冒稱未完成，重試仍開啟同一旅程', async ({
  page,
  request,
}) => {
  test.setTimeout(45000)
  const account = await createAccount(request)
  await seedLocalJourney(page, '回應遺失驗收')
  await page.goto('/guest/import')
  await loginAs(page, account)
  await page.getByRole('checkbox', { name: '確認以此帳號建立私人旅程', exact: true }).check()
  let committed!: () => void
  let release!: () => void
  const committedAtServer = new Promise<void>((resolve) => {
    committed = resolve
  })
  const dropReply = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(
    (url) => url.pathname.endsWith('/documents:commit'),
    async (route) => {
      const payload = route.request().postDataJSON() as {
        writes?: { update?: { name?: string; fields?: { status?: { stringValue?: string } } } }[]
      }
      const publishes = payload.writes?.some(
        ({ update }) =>
          /\/documents\/trips\/[^/]+$/u.test(update?.name ?? '') &&
          update?.fields?.status?.stringValue === 'active',
      )
      if (!publishes) return route.continue()
      // 真正提交至 Emulator，僅遺失傳回瀏覽器的回應；不偽造伺服器資料。
      const response = await route.fetch()
      expect(response.ok()).toBe(true)
      committed()
      await dropReply
      await route.abort('failed')
    },
  )
  try {
    await page.getByRole('button', { name: '確認匯入私人帳號', exact: true }).click()
    await committedAtServer
    await page.getByRole('button', { name: '暫停匯入', exact: true }).click()
  } finally {
    release()
  }
  await expect(page.getByText('已匯入私人帳號。', { exact: true })).toBeVisible({
    timeout: 15000,
  })
  await expect(
    page.getByText('已暫停匯入，已確認的進度與本機資料都保留。', { exact: true }),
  ).toHaveCount(0)
  const target = await page
    .getByRole('link', { name: '開啟私人旅程', exact: true })
    .getAttribute('href')
  await page.reload()
  await expect(page.getByRole('link', { name: '開啟私人旅程', exact: true })).toHaveAttribute(
    'href',
    target!,
  )
  expect(
    await page.evaluate(() => sessionStorage.getItem('tripsync-custom-guest-v1')),
  ).not.toBeNull()
})

test('取消與離線失敗保留來源，連線恢復後能接續確認匯入', async ({ page, request, context }) => {
  const account = await createAccount(request)
  await seedLocalJourney(page, '離線恢復的旅程')
  const original = await page.evaluate(() => sessionStorage.getItem('tripsync-custom-guest-v1'))
  await page.goto('/guest/import')
  await loginAs(page, account)
  await page.getByRole('link', { name: '取消並保留本機旅程', exact: true }).click()
  await expect(page.getByRole('heading', { name: '離線恢復的旅程', exact: true })).toBeVisible()
  expect(await page.evaluate(() => sessionStorage.getItem('tripsync-custom-guest-v1'))).toBe(
    original,
  )
  await page.getByRole('link', { name: '登入並預覽匯入', exact: true }).click()
  await page.getByRole('checkbox', { name: '確認以此帳號建立私人旅程', exact: true }).check()
  await context.setOffline(true)
  await page.getByRole('button', { name: '確認匯入私人帳號', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('目前離線')
  expect(await page.evaluate(() => sessionStorage.getItem('tripsync-custom-guest-v1'))).toBe(
    original,
  )
  await context.setOffline(false)
  await page.getByRole('button', { name: '確認匯入私人帳號', exact: true }).click()
  await expect(page.getByText('已匯入私人帳號。', { exact: true })).toBeVisible({
    timeout: 15000,
  })
})

test('更換登入帳號會清除舊確認，重新核對歸屬且保留本機原稿', async ({ page, request }) => {
  const first = await createAccount(request)
  const second = await createAccount(request)
  await seedLocalJourney(page, '帳號確認驗收')
  const original = await page.evaluate(() => sessionStorage.getItem('tripsync-custom-guest-v1'))
  await page.goto('/guest/import')
  await loginAs(page, first)
  await page.getByRole('checkbox', { name: '確認以此帳號建立私人旅程', exact: true }).check()
  await page.evaluate(async () => {
    const path = '/src/lib/firebase.ts'
    const { getFirebaseServices } = (await import(
      /* @vite-ignore */ path
    )) as typeof import('../../src/lib/firebase')
    await getFirebaseServices().auth.signOut()
  })
  await loginAs(page, second)
  await expect(page.getByText(second.email, { exact: true })).toBeVisible()
  await expect(
    page.getByRole('checkbox', { name: '確認以此帳號建立私人旅程', exact: true }),
  ).not.toBeChecked()
  await expect(page.getByRole('button', { name: '確認匯入私人帳號', exact: true })).toBeDisabled()
  expect(await page.evaluate(() => sessionStorage.getItem('tripsync-custom-guest-v1'))).toBe(
    original,
  )
})

test('新分頁沒有本機來源時，建立者仍可選取並恢復已保存的部分匯入', async ({
  page,
  request,
  context,
}) => {
  const account = await createAccount(request)
  await seedLocalJourney(page, '跨分頁恢復的匯入')
  await page.goto('/guest/import')
  await loginAs(page, account)
  await expect(
    page.getByRole('checkbox', { name: '確認以此帳號建立私人旅程', exact: true }),
  ).toBeVisible()
  await page.evaluate(async () => {
    const firebasePath = '/src/lib/firebase.ts',
      firestorePath = '/src/lib/firestore.ts'
    const localPath = '/src/guest/guest-store.ts',
      planPath = '/src/guest/guest-import.ts'
    const apiPath = '/src/guest/guest-import-store.ts'
    const { getFirebaseServices } = (await import(
      /* @vite-ignore */ firebasePath
    )) as typeof import('../../src/lib/firebase')
    const { getTripFirestore } = (await import(
      /* @vite-ignore */ firestorePath
    )) as typeof import('../../src/lib/firestore')
    const { readGuestTrip } = (await import(
      /* @vite-ignore */ localPath
    )) as typeof import('../../src/guest/guest-store')
    const { prepareGuestImport } = (await import(
      /* @vite-ignore */ planPath
    )) as typeof import('../../src/guest/guest-import')
    const { beginGuestImport, stageNextGuestImport } = (await import(
      /* @vite-ignore */ apiPath
    )) as typeof import('../../src/guest/guest-import-store')
    const user = getFirebaseServices().auth.currentUser!
    const db = getTripFirestore()
    const begun = await beginGuestImport(db, user, prepareGuestImport(readGuestTrip()))
    await stageNextGuestImport(db, user, begun)
  })
  const another = await context.newPage()
  await another.goto('/guest/import')
  expect(
    await another.evaluate(() => sessionStorage.getItem('tripsync-custom-guest-v1')),
  ).toBeNull()
  const resume = another.getByRole('button', { name: '接續「跨分頁恢復的匯入」', exact: true })
  await expect(resume).toBeVisible()
  await resume.click()
  await another.getByRole('checkbox', { name: '確認以此帳號建立私人旅程', exact: true }).check()
  await another.getByRole('button', { name: '繼續匯入私人帳號', exact: true }).click()
  await expect(another.getByText('已匯入私人帳號。', { exact: true })).toBeVisible({
    timeout: 15000,
  })
  expect(
    await page.evaluate(() => sessionStorage.getItem('tripsync-custom-guest-v1')),
  ).not.toBeNull()
})

test('自己的本機旅程登入後先預覽確認，再匯入為單一私人旅程，來源與帳號資料分開保留', async ({
  page,
  request,
}, testInfo) => {
  test.setTimeout(65000)
  const account = await createAccount(request)
  await page.goto('/guest')
  await page.getByLabel('旅程名稱', { exact: true }).fill('接續自己的台南行')
  await page.getByLabel('目的地', { exact: true }).fill('台南')
  await page.getByLabel('開始日期', { exact: true }).fill('2026-12-04')
  await page.getByLabel('結束日期', { exact: true }).fill('2026-12-04')
  await page.getByRole('button', { name: '儲存旅程', exact: true }).click()
  await page.getByRole('button', { name: '新增景點', exact: true }).click()
  await page.getByLabel('景點名稱', { exact: true }).fill('自己的展館')
  await page.getByText('更多設定（選填）', { exact: true }).click()
  await page.getByText('手動輸入座標', { exact: true }).click()
  await page.getByLabel('緯度', { exact: true }).fill('23')
  await page.getByLabel('經度', { exact: true }).fill('120')
  await page.getByRole('button', { name: '套用座標', exact: true }).click()
  await page.getByRole('button', { name: '調整位置', exact: true }).click()
  await page.getByRole('button', { name: '返回表單', exact: true }).click()
  await page.getByLabel('地址', { exact: true }).fill('台南測試地址')
  await page.getByRole('button', { name: '確認地址與地圖標記一致', exact: true }).click()
  await page.getByLabel('景點名稱', { exact: true }).fill('https://www.google.com/maps/search/?api=1&query=23,120')
  await page.getByRole('button', { name: '搜尋', exact: true }).click()
  await page.getByRole('button', { name: '儲存景點', exact: true }).click()
  await page.getByRole('link', { name: '編輯景點', exact: true }).click()
  await page.getByText('更多設定（選填）', { exact: true }).click()
  await page.getByRole('checkbox', { name: '記下本人偏好', exact: true }).check()
  await page.getByRole('button', { name: '儲存景點', exact: true }).click()
  await page.getByRole('button', { name: '每日行程', exact: true }).click()
  await page.getByRole('button', { name: '智慧排程', exact: true }).click()
  await page.getByRole('button', { name: '套用本機草稿', exact: true }).click()
  const original = await page.evaluate(() => sessionStorage.getItem('tripsync-custom-guest-v1'))
  const importLink = page.getByRole('link', { name: '登入並預覽匯入', exact: true })
  await expect(importLink).toBeVisible()
  await importLink.click()
  await loginAs(page, account)
  await expect(
    page.getByRole('heading', { name: '匯入自己的本機旅程', exact: true }),
  ).toBeVisible()
  await expect(page.getByText(account.email, { exact: true })).toBeVisible()
  await expect(
    page.getByText('本機偏好與救援歷史不會匯入，私人旅程只先加入目前帳號。', { exact: true }),
  ).toBeVisible()
  await page.getByRole('checkbox', { name: '確認以此帳號建立私人旅程', exact: true }).check()
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot({
    path: `.scratch/t21b-preview-${testInfo.project.name}.png`,
    fullPage: true,
  })
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
  ).toBe(false)
  await page.getByRole('button', { name: '確認匯入私人帳號', exact: true }).click()
  await expect(page.getByText('已匯入私人帳號。', { exact: true })).toBeVisible({
    timeout: 15000,
  })
  expect(await page.evaluate(() => sessionStorage.getItem('tripsync-custom-guest-v1'))).toBe(
    original,
  )
  const open = page.getByRole('link', { name: '開啟私人旅程', exact: true })
  const target = await open.getAttribute('href')
  await open.click()
  await expect(page.getByRole('heading', { name: '接續自己的台南行', exact: true })).toBeVisible()
  await expect(page.getByRole('list', { name: '當日時間軸' })).toContainText('自己的展館')
  const mapSearch = new URL('https://www.google.com/maps/search/?api=1')
  mapSearch.searchParams.set('query', '自己的展館,台南測試地址')
  await expect(page.getByRole('list', { name: '當日時間軸' }).getByRole('link', { name: '在 Google Maps 查看景點' }))
    .toHaveAttribute('href', mapSearch.href)
  await page.getByRole('button', { name: '景點收藏', exact: true }).click()
  await expect(page.getByRole('list', { name: '已收藏景點' }).getByRole('listitem')).toHaveCount(
    1,
  )
  await expect(page.getByRole('list', { name: '已收藏景點' })).toContainText('台南測試地址')
  await expect(page.getByRole('button', { name: '投一票', exact: true })).toBeVisible()
  await page.goto('/trips')
  await expect(page.getByRole('heading', { name: '接續自己的台南行', exact: true })).toHaveCount(
    1,
  )
  await page.goto('/guest/import')
  await expect(page.getByRole('link', { name: '開啟私人旅程', exact: true })).toHaveAttribute(
    'href',
    target!,
  )
  await expect(page.getByRole('button', { name: '確認匯入私人帳號', exact: true })).toHaveCount(0)
})
