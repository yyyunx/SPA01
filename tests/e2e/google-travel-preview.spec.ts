import { expect, test } from '@playwright/test'

test('公開高雄示範不使用 Google API 即可查看路線、打烊提醒及雨天救援', async ({ page }) => {
  const google: string[] = []
  page.on('request', (request) => {
    if (/\/__tripsync\/maps-demo\/|maps\.googleapis\.com|places\.googleapis\.com/u.test(request.url()))
      google.push(new URL(request.url()).host)
  })
  await page.goto('/demo')
  await page.getByRole('button', { name: '每日行程', exact: true }).click()
  await page.getByRole('button', { name: '12月5日', exact: true }).click()
  await page.getByRole('button', { name: '體驗路線與天氣檢查', exact: true }).click()
  const panel = page.getByRole('region', { name: '路線與天氣示範' })
  await expect(panel).toContainText('此情境使用模擬車程、營業時間與降雨資料。')
  await expect(panel.getByRole('heading', { name: '情境路線試算' })).toBeVisible()
  await expect(panel.getByRole('list', { name: '路線試算提醒' })).toContainText(/打狗英國領事館文化園區.*打烊/u)
  await expect(panel).toContainText('降水機率 80%')
  await panel.getByRole('button', { name: '用西子灣風景區的預報規劃雨天備案' }).click()
  await expect(page.getByLabel('發生事件')).toHaveValue('rain')
  await page.getByRole('button', { name: '預覽救援草稿', exact: true }).click()
  await expect(page.getByRole('button', { name: '確認套用救援', exact: true })).toBeVisible()
  expect(google).toEqual([])
})

test('本機行程可批次試算路段、核對逐時天氣並帶入雨天救援', async ({ page }) => {
  test.skip(process.env.VITE_GOOGLE_MAPS_DEMO_KEY !== 'playwright-test-key', '以測試金鑰攔截 Google 查詢。')
  await page.clock.setFixedTime(new Date('2026-12-15T00:15:00Z'))
  let routeCalls = 0
  let weatherCalls = 0
  await page.route('**/__tripsync/maps-demo/route', async (route) => {
    routeCalls++
    expect(route.request().postDataJSON()).toMatchObject({ mode: 'driving', points: [
      { lat: 22.67, lng: 120.29 }, { lat: 22.68, lng: 120.29 }, { lat: 22.69, lng: 120.29 },
    ] })
    await route.fulfill({ json: { routes: [{ legs: [
      { duration: '4200s', distanceMeters: 1600 }, { duration: '720s', distanceMeters: 1400 },
    ] }] } })
  })
  await page.route('**/__tripsync/maps-demo/weather?**', async (route) => {
    weatherCalls++
    expect(new URL(route.request().url()).searchParams.get('lat')).toBe('22.68')
    await route.fulfill({ json: { forecastHours: [{
      interval: { startTime: '2026-12-15T02:00:00Z', endTime: '2026-12-15T03:00:00Z' },
      precipitation: { probability: { percent: 80 } },
      weatherCondition: { description: { text: '陣雨' } },
    }] } })
  })

  await page.goto('/guest')
  await page.evaluate(async () => {
    const storePath = '/src/guest/guest-store.ts'
    const { storeNewGuestTrip, saveGuestTrip } = await import(/* @vite-ignore */ storePath) as typeof import('../../src/guest/guest-store')
    const day = Date.UTC(2026, 11, 15) / 86400000
    const trip = storeNewGuestTrip({ name: '高雄行程', destination: '高雄', startDay: day, endDay: day,
      timeZone: 'Asia/Taipei', coverUrl: '', description: '' })
    const location = { lat: 22.68, lng: 120.29 }
    const hours = { mon: null, tue: [[540, 625]] as [number, number][], wed: null, thu: null, fri: null, sat: null, sun: null }
    const park = { id: 'park', name: '湖畔公園', category: 'nature' as const, location,
      notes: '', stayMinutes: 20, sourceUrl: '', hours, mustVisit: false }
    const entry = trip.days[0]
    const draft = { ...entry.draft, mode: 'driving' as const,
      origin: { name: '飯店', location: { lat: 22.67, lng: 120.29 } },
      destination: { name: '車站', location: { lat: 22.69, lng: 120.29 } },
      items: [{ id: 'park-visit', placeId: park.id, name: park.name, kind: 'visit' as const,
        location, start: 600, minutes: 20, opening: park.hours.tue }],
    }
    saveGuestTrip(trip.localId, trip.revision, { ...trip, places: [park], days: [{ ...entry, revision: 1, draft }] })
  })
  await page.reload()
  await page.getByRole('button', { name: '每日行程', exact: true }).click()
  expect([routeCalls, weatherCalls]).toEqual([0, 0])
  await page.getByRole('button', { name: '檢查路線與天氣', exact: true }).click()
  await expect(page.getByText('湖畔公園 · 預計 10:10 抵達 · Google Maps 預估 70 分鐘')).toBeVisible()
  await expect(page.getByText('依路線試算，這個停留時段可能遇到休息或打烊。')).toBeVisible()
  await expect(page.getByText(/降水機率 80% · 建議準備室內備案/u)).toBeVisible()
  expect([routeCalls, weatherCalls]).toEqual([1, 1])
  await page.getByRole('button', { name: '用湖畔公園的預報規劃雨天備案' }).click()
  await expect(page.getByLabel('發生事件')).toHaveValue('rain')
  await expect(page.getByLabel('雨勢影響至', { exact: true })).toHaveValue('11:00')
  await expect(page.getByRole('checkbox', { name: '湖畔公園' })).toBeChecked()
})
