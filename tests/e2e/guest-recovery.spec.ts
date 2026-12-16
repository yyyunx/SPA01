import { expect, test } from '@playwright/test'

test('本機救援拒絕持久來源新版後，可重新讀取並再次預覽套用', async ({ page }) => {
  await page.goto('/guest')
  await page.evaluate(async () => {
    const path = '/src/guest/guest-store.ts'
    const { storeNewGuestTrip, saveGuestTrip } = (await import(
      /* @vite-ignore */ path
    )) as typeof import('../../src/guest/guest-store')
    const day = Date.UTC(2026, 11, 4) / 86400000
    const trip = storeNewGuestTrip({
      name: '救援版本恢復',
      destination: '台南',
      startDay: day,
      endDay: day,
      timeZone: 'Asia/Taipei',
      coverUrl: '',
      description: '',
    })
    saveGuestTrip(trip.localId, trip.revision, {
      ...trip,
      days: [
        {
          day,
          revision: 1,
          draft: {
            ...trip.days[0].draft,
            items: [
              {
                id: 'reserved',
                name: '預約集合',
                kind: 'fixed',
                placeId: null,
                location: { lat: 23, lng: 120 },
                start: 720,
                minutes: 30,
                opening: null,
              },
            ],
          },
        },
      ],
    })
  })
  await page.reload()
  await page.getByRole('button', { name: '每日行程', exact: true }).click()
  await page.getByRole('button', { name: '行程救援', exact: true }).click()
  const rescue = page.getByRole('region', { name: '行程救援', exact: true })
  await rescue.getByText('進階設定', { exact: true }).click()
  await rescue.getByLabel('目前位置', { exact: true }).selectOption('manual')
  await rescue.getByLabel('目前緯度', { exact: true }).fill('23')
  await rescue.getByLabel('目前經度', { exact: true }).fill('120')
  await rescue.getByRole('button', { name: '重新規劃行程', exact: true }).click()
  await expect(rescue.getByRole('button', { name: '套用新行程', exact: true })).toBeVisible()
  await page.evaluate(async () => {
    const path = '/src/guest/guest-store.ts'
    const { readGuestTrip, saveGuestTrip } = (await import(
      /* @vite-ignore */ path
    )) as typeof import('../../src/guest/guest-store')
    const trip = readGuestTrip()!
    saveGuestTrip(trip.localId, trip.revision, {
      ...trip,
      settings: { ...trip.settings, description: '較新的來源' },
    })
  })
  await rescue.getByRole('button', { name: '套用新行程', exact: true }).click()
  await expect(rescue.getByRole('alert')).toContainText('本機旅程已有新版')
  await rescue.getByRole('button', { name: '重新讀取救援輸入', exact: true }).click()
  await expect(rescue.getByRole('button', { name: '重新規劃行程', exact: true })).toBeEnabled()
  await rescue.getByRole('button', { name: '重新規劃行程', exact: true }).click()
  await rescue.getByRole('button', { name: '套用新行程', exact: true }).click()
  await expect(page.getByText('已套用本機救援行程。', { exact: true })).toBeVisible()
})
