import { expect, test } from '@playwright/test'
import { createVerifiedAccount, loginAs } from './verified-account'

test('選取先前匯入後重新讀取仍保留選擇，不改成目前分頁的另一份本機旅程', async ({
  page,
  request,
  context,
}) => {
  const account = await createVerifiedAccount(request)
  await page.goto('/guest')
  await page.evaluate(async () => {
    const path = '/src/guest/guest-store.ts'
    const { storeNewGuestTrip } = (await import(
      /* @vite-ignore */ path
    )) as typeof import('../../src/guest/guest-store')
    const day = Date.UTC(2026, 11, 4) / 86400000
    storeNewGuestTrip({
      name: '目前分頁原稿',
      destination: '台南',
      startDay: day,
      endDay: day,
      timeZone: 'Asia/Taipei',
      coverUrl: '',
      description: '',
    })
  })
  const original = await page.evaluate(() => sessionStorage.getItem('tripsync-custom-guest-v1'))
  await page.goto('/guest/import')
  await loginAs(page, account)
  await expect(
    page.getByRole('checkbox', { name: '確認以此帳號建立私人旅程', exact: true }),
  ).toBeVisible()
  await page.evaluate(async () => {
    const firebasePath = '/src/lib/firebase.ts',
      firestorePath = '/src/lib/firestore.ts'
    const modelPath = '/src/guest/guest-trip.ts',
      planPath = '/src/guest/guest-import.ts'
    const apiPath = '/src/guest/guest-import-store.ts'
    const { getFirebaseServices } = (await import(
      /* @vite-ignore */ firebasePath
    )) as typeof import('../../src/lib/firebase')
    const { getTripFirestore } = (await import(
      /* @vite-ignore */ firestorePath
    )) as typeof import('../../src/lib/firestore')
    const { createGuestTrip } = (await import(
      /* @vite-ignore */ modelPath
    )) as typeof import('../../src/guest/guest-trip')
    const { prepareGuestImport } = (await import(
      /* @vite-ignore */ planPath
    )) as typeof import('../../src/guest/guest-import')
    const { beginGuestImport } = (await import(
      /* @vite-ignore */ apiPath
    )) as typeof import('../../src/guest/guest-import-store')
    const day = Date.UTC(2026, 11, 4) / 86400000
    const earlier = createGuestTrip({
      name: '先前已選的匯入',
      destination: '台南',
      startDay: day,
      endDay: day,
      timeZone: 'Asia/Taipei',
      coverUrl: '',
      description: '',
    })
    await beginGuestImport(
      getTripFirestore(),
      getFirebaseServices().auth.currentUser!,
      prepareGuestImport(earlier),
    )
  })
  await page.reload()
  await page.getByRole('button', { name: '接續「先前已選的匯入」', exact: true }).click()
  const preview = page.getByRole('region', { name: '匯入內容預覽', exact: true })
  await expect(
    preview.getByRole('heading', { name: '先前已選的匯入', exact: true }),
  ).toBeVisible()
  await page.getByRole('checkbox', { name: '確認以此帳號建立私人旅程', exact: true }).check()
  await context.setOffline(true)
  await page.getByRole('button', { name: '繼續匯入私人帳號', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('目前離線')
  await context.setOffline(false)
  await page.getByRole('button', { name: '重新讀取匯入進度', exact: true }).click()
  await expect(
    page.getByRole('checkbox', { name: '確認以此帳號建立私人旅程', exact: true }),
  ).toBeEnabled()
  await expect(
    preview.getByRole('heading', { name: '先前已選的匯入', exact: true }),
  ).toBeVisible()
  expect(await page.evaluate(() => sessionStorage.getItem('tripsync-custom-guest-v1'))).toBe(
    original,
  )
})
