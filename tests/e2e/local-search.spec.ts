import { expect, test } from '@playwright/test'
import { createVerifiedAccount, loginAs } from './verified-account'

test('智慧草稿顯示實際局部調整，採用後保留固定活動時間', async ({ page, request }) => {
  test.setTimeout(65000)
  const account = await createVerifiedAccount(request)
  await page.route('https://tiles.openfreemap.org/**', (route) => route.abort())
  await page.goto('/trips')
  await loginAs(page, account)
  await page.getByRole('button', { name: '建立旅程', exact: true }).click()
  await page.getByLabel('旅程名稱', { exact: true }).fill('局部搜尋驗收')
  await page.getByLabel('目的地', { exact: true }).fill('台南')
  await page.getByLabel('開始日期', { exact: true }).fill('2026-12-04')
  await page.getByLabel('結束日期', { exact: true }).fill('2026-12-04')
  await page.getByRole('button', { name: '儲存旅程', exact: true }).click()
  await expect(page.getByRole('heading', { name: '局部搜尋驗收' })).toBeVisible({
    timeout: 15000,
  })

  await page.evaluate(
    async ({ tripId, day }) => {
      const firebasePath = '/src/lib/firebase.ts'
      const firestorePath = '/src/lib/firestore.ts'
      const placePath = '/src/places/place-store.ts'
      const votePath = '/src/places/vote-store.ts'
      const dayPath = '/src/scheduling/day-store.ts'
      const { getFirebaseServices } = (await import(
        firebasePath
      )) as typeof import('../../src/lib/firebase')
      const { getTripFirestore } = (await import(
        firestorePath
      )) as typeof import('../../src/lib/firestore')
      const { savePlace } = (await import(
        placePath
      )) as typeof import('../../src/places/place-store')
      const { setOwnVote } = (await import(
        votePath
      )) as typeof import('../../src/places/vote-store')
      const { newDay, saveDay } = (await import(
        dayPath
      )) as typeof import('../../src/scheduling/day-store')
      const { auth } = getFirebaseServices()
      const user = auth.currentUser
      if (!user) throw new Error('Emulator 驗收帳號尚未登入。')
      const db = getTripFirestore()
      const location = { lat: 23, lng: 120 }
      const hours = {
        mon: null,
        tue: null,
        wed: null,
        thu: null,
        fri: null,
        sat: null,
        sun: null,
      }
      const items = [
        ['b', '展館乙'],
        ['a', '展館甲'],
        ['c', '展館丙'],
      ]
      for (const [id, name] of items) {
        await savePlace(db, tripId, user.uid, id, {
          name,
          location,
          hours,
          category: 'culture',
          notes: '',
          sourceUrl: '',
          stayMinutes: 20,
        })
        if (id !== 'c')
          await setOwnVote(db, tripId, { placeId: id, voterId: user.uid, voted: true })
      }
      const base = newDay()
      base.end = 720
      base.items = items.map(([id, name]) => ({
        id,
        name,
        placeId: id,
        kind: 'visit',
        location,
        minutes: 20,
        start: null,
        opening: null,
      }))
      base.items.push({
        id: 'fixed',
        name: '已付訂金的活動',
        kind: 'fixed',
        placeId: null,
        location,
        start: 690,
        minutes: 30,
        opening: null,
      })
      base.overrides = [
        { from: 'a', to: 'b', minutes: 6 },
        { from: 'b', to: 'a', minutes: 4 },
        { from: 'a', to: 'c', minutes: 1 },
        { from: 'b', to: 'c', minutes: 7 },
        { from: 'c', to: 'a', minutes: 7 },
        { from: 'c', to: 'b', minutes: 3 },
      ]
      await saveDay(db, tripId, day, 'Asia/Taipei', 0, base)
    },
    {
      tripId: new URL(page.url()).pathname.split('/').at(-1)!,
      day: Math.floor(Date.UTC(2026, 11, 4) / 86_400_000),
    },
  )

  await page.getByRole('button', { name: '每日行程', exact: true }).click()
  const timeline = page.getByRole('list', { name: '當日時間軸' })
  await expect(timeline.getByRole('heading').first()).toHaveText('展館乙')
  await page.getByRole('button', { name: '智慧排程', exact: true }).click()
  await page.getByRole('button', { name: '產生智慧草稿', exact: true }).click()
  const proposal = page.getByRole('region', { name: '智慧排程草稿' })
  await expect(proposal.getByText('局部搜尋採用 1 輪調整。', { exact: false })).toBeVisible()
  const preview = proposal.getByRole('list', { name: '智慧草稿時間軸' })
  await expect(preview.getByRole('listitem').first()).toContainText('展館甲')
  await expect(preview.getByRole('listitem').last()).toContainText('11:30–12:00')
  await expect(timeline.getByRole('heading').first()).toHaveText('展館乙')
  await proposal.getByRole('button', { name: '套用到共用行程', exact: true }).click()
  await expect(timeline.getByRole('heading')).toHaveText([
    '展館甲',
    '展館丙',
    '展館乙',
    '已付訂金的活動',
  ])
})
