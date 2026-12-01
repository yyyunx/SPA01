import { expect, test } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
import { createVerifiedAccount, loginAs } from './verified-account'

test('可比較並切換多目標方案，切到少移動後仍會拒絕過期套用', async ({
  browser,
  page,
  request,
  isMobile,
}, info) => {
  test.setTimeout(65000)
  const account = await createVerifiedAccount(request)
  await page.route('https://tiles.openfreemap.org/**', (route) => route.abort())
  await page.goto('/trips')
  await loginAs(page, account)
  await page.getByRole('button', { name: '建立旅程', exact: true }).click()
  await page.getByLabel('旅程名稱', { exact: true }).fill('多目標比較驗收')
  await page.getByLabel('目的地', { exact: true }).fill('台南')
  await page.getByLabel('開始日期', { exact: true }).fill('2026-12-04')
  await page.getByLabel('結束日期', { exact: true }).fill('2026-12-04')
  await page.getByRole('button', { name: '儲存旅程', exact: true }).click()
  await expect(page.getByRole('heading', { name: '多目標比較驗收' })).toBeVisible({
    timeout: 15000,
  })

  await page.evaluate(
    async ({ id, day }) => {
      const firebaseModule = '/src/lib/firebase.ts'
      const firestoreModule = '/src/lib/firestore.ts'
      const placesModule = '/src/places/place-store.ts'
      const votesModule = '/src/places/vote-store.ts'
      const scheduleModule = '/src/scheduling/day-store.ts'
      const { getFirebaseServices } = (await import(
        firebaseModule
      )) as typeof import('../../src/lib/firebase')
      const { getTripFirestore } = (await import(
        firestoreModule
      )) as typeof import('../../src/lib/firestore')
      const { savePlace } = (await import(
        placesModule
      )) as typeof import('../../src/places/place-store')
      const { setOwnVote } = (await import(
        votesModule
      )) as typeof import('../../src/places/vote-store')
      const { newDay, saveDay } = (await import(
        scheduleModule
      )) as typeof import('../../src/scheduling/day-store')
      const uid = getFirebaseServices().auth.currentUser?.uid
      if (!uid) throw new Error('Emulator 驗收帳號尚未登入。')
      const db = getTripFirestore()
      const origin = { lat: 23, lng: 120 }
      const hours = {
        mon: null,
        tue: null,
        wed: null,
        thu: null,
        fri: null,
        sat: null,
        sun: null,
      }
      const common = { category: 'culture' as const, hours, notes: '', sourceUrl: '' }
      await savePlace(db, id, uid, 'far', {
        ...common,
        name: '長程展館',
        stayMinutes: 8,
        location: { ...origin, lat: 23.027 },
      })
      await savePlace(db, id, uid, 'near', {
        ...common,
        name: '街區展館',
        stayMinutes: 45,
        location: origin,
      })
      await setOwnVote(db, id, { placeId: 'far', voterId: uid, voted: true })
      await saveDay(db, id, day, 'Asia/Taipei', 0, {
        ...newDay(),
        end: 600,
        origin: { name: '出發', location: origin },
      })
    },
    {
      id: new URL(page.url()).pathname.split('/').at(-1)!,
      day: Math.floor(Date.UTC(2026, 11, 4) / 86_400_000),
    },
  )

  await page.getByRole('button', { name: '每日行程', exact: true }).click()
  await page.getByRole('button', { name: '智慧排程', exact: true }).click()
  await page.getByRole('button', { name: '產生智慧草稿', exact: true }).click()
  const comparison = page.getByRole('region', { name: '方案比較' })
  const balanced = comparison.getByRole('radio', { name: /偏好均衡/u })
  const lessTravel = comparison.getByRole('radio', { name: /少移動/u })
  await expect(balanced).toBeChecked()
  const preview = page.getByRole('list', { name: '智慧草稿時間軸' })
  await expect(preview.getByText('長程展館', { exact: true })).toBeVisible()
  const beforeAfter = page.getByRole('region', { name: '行程前後比較' })
  await expect(beforeAfter.getByRole('img', { name: '原序與草稿路線示意' })).toBeVisible()
  await mkdir('.scratch', { recursive: true })
  await beforeAfter.screenshot({ path: `.scratch/t15-${info.project.name}-route.png` })
  if (isMobile) {
    await lessTravel.tap()
  } else {
    await balanced.focus()
    await page.keyboard.press('ArrowRight')
    await expect(lessTravel).toBeFocused()
  }
  await expect(lessTravel).toBeChecked()
  await expect(preview.getByText('街區展館', { exact: true })).toBeVisible()
  await expect(page.getByText('這天還沒有行程項目。')).toBeVisible()

  const otherBrowser = await browser.newContext({ viewport: page.viewportSize() ?? undefined })
  try {
    const peer = await otherBrowser.newPage()
    await peer.route('https://tiles.openfreemap.org/**', (route) => route.abort())
    await peer.goto(page.url())
    await loginAs(peer, account)
    await peer.getByRole('button', { name: '景點收藏', exact: true }).click()
    const near = peer
      .getByRole('list', { name: '已收藏景點' })
      .getByRole('listitem')
      .filter({ hasText: '街區展館' })
    await near.getByRole('button', { name: '投一票', exact: true }).click()
    await expect(near.getByRole('button', { name: '撤回投票', exact: true })).toBeVisible()
    await peer.getByRole('button', { name: '每日行程', exact: true }).click()

    const apply = page.getByRole('button', { name: '套用到共用行程', exact: true })
    await apply.click()
    await expect(page.getByText(/排程輸入有新版/u)).toBeVisible()
    await expect(peer.getByText('這天還沒有行程項目。')).toBeVisible()
    await peer.getByRole('button', { name: '景點收藏', exact: true }).click()
    await near.getByRole('button', { name: '撤回投票', exact: true }).click()
    await expect(near.getByRole('button', { name: '投一票', exact: true })).toBeVisible()
    await peer.getByRole('button', { name: '每日行程', exact: true }).click()
    await page.getByRole('button', { name: '重新讀取排程輸入', exact: true }).click()
    await page.getByRole('button', { name: '產生智慧草稿', exact: true }).click()
    await expect(comparison.getByRole('radio')).toHaveCount(2)
    await lessTravel.check()
    await expect(preview.getByText('街區展館', { exact: true })).toBeVisible()
    await apply.click()
    await expect(
      peer.getByRole('list', { name: '當日時間軸' }).getByRole('heading', { name: '街區展館' }),
    ).toBeVisible()
  } finally {
    await otherBrowser.close()
  }
})
