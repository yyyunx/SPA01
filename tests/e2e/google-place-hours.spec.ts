import { expect, test } from '@playwright/test'

test('本機 Google 資料與自訂營業時間分開操作，跨過打烊時間會提醒', async ({ page }) => {
  test.skip(process.env.VITE_GOOGLE_MAPS_DEMO_KEY !== 'playwright-test-key', '使用測試金鑰攔截 Google Maps SDK。')
  await page.route('https://maps.googleapis.com/maps/api/js?*', (route) => route.fulfill({
    contentType: 'application/javascript',
    body: `
      class Place {
        constructor({ id }) { this.id = id }
        static async searchByText() {
          return { places: [{ id: 'museum-test-id', displayName: '測試展館', formattedAddress: '台南' }] }
        }
        async fetchFields() {
          return { place: { ...this, regularOpeningHours: {
            weekdayDescriptions: ['星期五 09:00–10:00'],
            periods: [{ open: { day: 5, hour: 9, minute: 0 }, close: { day: 5, hour: 10, minute: 0 } }],
          } } }
        }
      }
      window.google = { maps: { importLibrary: async () => ({ Place }) } }
      window.tripSyncGoogleMapsReady()
    `,
  }))

  await page.goto('/guest')
  await page.getByLabel('旅程名稱', { exact: true }).fill('營業時間測試')
  await page.getByLabel('目的地', { exact: true }).fill('台南')
  await page.getByLabel('開始日期', { exact: true }).fill('2026-12-04')
  await page.getByLabel('結束日期', { exact: true }).fill('2026-12-04')
  await page.getByRole('button', { name: '儲存旅程', exact: true }).click()
  await page.getByRole('button', { name: '新增景點', exact: true }).click()
  await page.getByLabel('景點名稱', { exact: true }).fill('測試展館')
  await expect(page.getByLabel('緯度', { exact: true })).toBeHidden()
  await page.getByText('更多設定（選填）', { exact: true }).click()
  await page.getByText('自訂營業時間', { exact: true }).click()
  await page.getByText('本機 Google 資料', { exact: true }).click()
  const manual = page.getByText('只填已知的可造訪時段。休館填「休息」，空白會標為待確認。', { exact: true })
  await expect(manual).toBeVisible()
  await expect(page.getByLabel('星期五', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '查詢 Google Maps 營業時間' }).click()
  await page.getByRole('button', { name: '使用此景點的營業資訊' }).click()
  await expect(page.getByText('星期五 09:00–10:00')).toBeVisible()
  await expect(manual).toBeVisible()
  await page.getByRole('button', { name: '儲存景點', exact: true }).click()
  await page.getByRole('button', { name: '每日行程', exact: true }).click()
  await page.getByRole('button', { name: '編輯本機行程', exact: true }).click()
  await page.getByLabel('選擇收藏景點').selectOption({ label: '測試展館' })
  await page.getByRole('button', { name: '加入時間軸', exact: true }).click()
  const time = page.getByLabel('測試展館的開始時間', { exact: true })
  const warning = page.getByText('這個停留時段可能遇到休息或打烊。', { exact: true })
  await time.fill('09:30')
  await expect(warning).toBeVisible()
  await time.fill('09:15')
  await expect(warning).toBeHidden()
})
