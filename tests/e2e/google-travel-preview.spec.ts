import { expect, test } from '@playwright/test'

test('公開高雄示範不使用 Google API 即可查看路線、打烊提醒及雨天救援', async ({ page }) => {
  await page.route('https://tiles.openfreemap.org/**', (route) => route.abort())
  const google: string[] = []
  page.on('request', (request) => {
    if (/\/__tripsync\/maps-demo\/|maps\.googleapis\.com|places\.googleapis\.com|api\.open-meteo\.com/u.test(request.url()))
      google.push(new URL(request.url()).host)
  })
  await page.goto('/demo')
  await page.getByRole('button', { name: '每日行程', exact: true }).click()
  await page.getByRole('button', { name: '12月5日', exact: true }).click()
  await page.getByRole('button', { name: '體驗路線與天氣檢查', exact: true }).click()
  const panel = page.getByRole('region', { name: '路線與天氣示範' })
  await expect(panel).toContainText('模擬車程、營業時間與降雨資料')
  await expect(panel).toContainText('實際路線 未取得')
  await expect(panel).toContainText('當日天氣')
  await expect(panel).toContainText('高雄市')
  await expect(panel.getByRole('table')).toBeHidden()
  await panel.getByText('查看逐時天氣', { exact: true }).click()
  await expect(panel.getByRole('region', { name: '高雄市逐時天氣' })).toContainText('2026-12-05 · 模擬資料')
  await panel.getByText('詳細路段試算', { exact: true }).click()
  await expect(panel.getByRole('table')).toContainText('直線')
  await panel.getByText('查看行程提醒', { exact: false }).click()
  await expect(panel.getByRole('list', { name: '路線試算提醒' })).toContainText(/打狗英國領事館文化園區.*打烊/u)
  const demoTimeline = page.getByRole('list', { name: '示範當日時間軸' })
  await expect(demoTimeline.getByRole('complementary', { name: '該站天氣' })).toHaveCount(5)
  await expect(demoTimeline).toContainText('降雨 80%')
  await expect(demoTimeline).toContainText('模擬交通')
  await demoTimeline.getByRole('button', { name: '用西子灣風景區的預報規劃雨天備案' }).click()
  await expect(page.getByRole('radio', { name: '突然下雨', exact: true })).toBeChecked()
  await page.getByRole('button', { name: '重新規劃行程', exact: true }).click()
  await expect(page.getByRole('button', { name: '套用新行程', exact: true })).toBeVisible()
  await expect(page.getByRole('list', { name: '原本行程', exact: true })).toContainText('西子灣風景區')
  await expect(page.getByRole('list', { name: '調整後行程', exact: true })).not.toContainText('西子灣風景區')
  await page.getByRole('button', { name: '保留原行程', exact: true }).click()
  await expect(demoTimeline).toContainText('西子灣風景區')
  expect(google).toEqual([])
})

test('本機行程可批次試算路段、核對逐時天氣並帶入雨天救援', async ({ page }) => {
  test.skip(process.env.VITE_GOOGLE_MAPS_DEMO_KEY !== 'playwright-test-key', '以測試金鑰攔截 Google 查詢。')
  await page.route('https://tiles.openfreemap.org/**', (route) => route.abort())
  await page.clock.setFixedTime(new Date('2026-12-15T00:15:00Z'))
  let routeCalls = 0
  let weatherCalls = 0
  let rejectRequests = false
  await page.route('**/__tripsync/maps-demo/route', async (route) => {
    if (rejectRequests) return route.fulfill({ status: 503, json: {} })
    routeCalls++
    expect(route.request().postDataJSON()).toMatchObject({ mode: 'driving', points: [
      { lat: 22.67, lng: 120.29 }, { lat: 22.68, lng: 120.29 },
      { lat: 22.682, lng: 120.29 }, { lat: 22.69, lng: 120.29 },
    ] })
    await route.fulfill({ json: { routes: [{ legs: [
      { duration: '4200s', distanceMeters: 1600 }, { duration: '480s', distanceMeters: 400 },
      { duration: '720s', distanceMeters: 1400 },
    ] }] } })
  })
  await page.route('**/__tripsync/maps-demo/weather?**', async (route) => {
    if (rejectRequests) return route.fulfill({ status: 503, json: {} })
    weatherCalls++
    expect(new URL(route.request().url()).searchParams.get('lat')).toBe('22.68')
    await route.fulfill({ json: { forecastHours: [{
      interval: { startTime: '2026-12-15T02:00:00Z', endTime: '2026-12-15T03:00:00Z' },
      precipitation: { probability: { percent: 80 } },
      temperature: { degrees: 22.4 },
      weatherCondition: { type: 'RAIN', description: { text: '陣雨' } },
    }] } })
  })
  await page.route('https://api.open-meteo.com/**', (route) => route.fulfill({ status: 503, json: {} }))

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
    const museum = { ...park, id: 'museum', name: '室內導覽', category: 'culture' as const,
      location: { lat: 22.682, lng: 120.29 } }
    const entry = trip.days[0]
    const draft = { ...entry.draft, mode: 'driving' as const,
      origin: { name: '飯店', location: { lat: 22.67, lng: 120.29 } },
      destination: { name: '車站', location: { lat: 22.69, lng: 120.29 } },
      items: [
        { id: 'park-visit', placeId: park.id, name: park.name, kind: 'visit' as const,
          location, start: 600, minutes: 20, opening: park.hours.tue },
        { id: 'museum-fixed', placeId: museum.id, name: museum.name, kind: 'fixed' as const,
          location: museum.location, start: 635, minutes: 20, opening: null },
      ],
    }
    saveGuestTrip(trip.localId, trip.revision, { ...trip, places: [park, museum], days: [{ ...entry, revision: 1, draft }] })
  })
  await page.reload()
  await page.getByRole('button', { name: '每日行程', exact: true }).click()
  expect([routeCalls, weatherCalls]).toEqual([0, 0])
  await expect(page.getByRole('region', { name: 'Google 路線與天氣', exact: true })).toContainText('尚未檢查')
  await page.getByRole('button', { name: '檢查路線與天氣', exact: true }).click()
  const routePanel = page.getByRole('region', { name: 'Google 路線與天氣', exact: true })
  await expect(routePanel).toContainText('實際路線 3.4 公里')
  await expect(routePanel.getByRole('table')).toBeHidden()
  await routePanel.getByText('詳細路段試算', { exact: true }).click()
  const leg = routePanel.getByRole('row').filter({ hasText: '湖畔公園' })
  await expect(leg).toContainText('10:10')
  await expect(leg).toContainText('70 分鐘')
  await expect(leg).toContainText('實際路線 1.6 公里')
  const timeline = page.getByRole('list', { name: '本機當日時間軸' })
  await expect(timeline.getByText('Google Maps 預估 70 分鐘 · 實際路線 1.6 公里')).toBeVisible()
  await expect(page.getByText('依路線試算，這個停留時段可能遇到休息或打烊。')).toBeVisible()
  const museum = timeline.getByRole('listitem').filter({ has: page.getByRole('heading', { name: '室內導覽' }) })
  await expect(museum.getByRole('complementary', { name: '該站天氣' })).toContainText('22°C')
  await expect(museum).toContainText('降雨 80%')
  await expect(museum).toContainText('前往時留意降雨')
  await expect(museum.getByRole('button', { name: /雨天備案/u })).toHaveCount(0)
  expect([routeCalls, weatherCalls]).toEqual([1, 1])
  await page.getByRole('button', { name: '用湖畔公園的預報規劃雨天備案' }).click()
  await expect(page.getByRole('radio', { name: '突然下雨', exact: true })).toBeChecked()
  await expect(page.getByLabel('雨勢影響至', { exact: true })).toHaveValue('11:00')
  await expect(page.getByRole('checkbox', { name: '湖畔公園' })).toBeChecked()
  await page.getByRole('button', { name: '關閉救援', exact: true }).click()
  rejectRequests = true
  await page.clock.setFixedTime(new Date('2026-12-15T00:32:00Z'))
  await routePanel.getByRole('button', { name: '重新檢查', exact: true }).click()
  await expect(routePanel.getByRole('alert')).toHaveText('檢查失敗')
  await expect(routePanel).toContainText('實際路線 未取得')
  await expect(routePanel).toContainText('沿用行程估算')
  await expect(timeline.getByRole('complementary', { name: '該站天氣' }).first()).toContainText('Google 天氣暫時無法提供資料')
  await page.getByRole('button', { name: '編輯本機行程', exact: true }).click()
  await page.getByLabel('室內導覽的開始時間', { exact: true }).fill('10:40')
  await page.getByRole('button', { name: '儲存本機行程', exact: true }).click()
  await expect(routePanel).toContainText('行程已更新，請重新檢查')
  await expect(timeline.getByRole('complementary', { name: '該站天氣' })).toHaveCount(0)
})
