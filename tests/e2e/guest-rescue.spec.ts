import { expect, test } from '@playwright/test'

test('本機六類救援可預覽套用，日程歷史原子保存、拒絕舊輸入並避免重複套用', async ({
  page,
  context,
}, testInfo) => {
  const firebase: string[] = []
  context.on('request', (request) => {
    if (
      /firestore\.googleapis|identitytoolkit|securetoken|127\.0\.0\.1:(8080|9099)/u.test(
        request.url(),
      )
    )
      firebase.push(new URL(request.url()).origin)
  })
  await page.goto('/guest')
  const result = await page.evaluate(async () => {
    const storePath = '/src/guest/guest-store.ts'
    const modelPath = '/src/guest/guest-trip.ts'
    const editorPath = '/src/places/PlaceEditor.tsx'
    const {
      storeNewGuestTrip,
      saveGuestTrip,
      readGuestTrip,
      previewGuestRescue,
      applyGuestRescue,
    } = (await import(
      /* @vite-ignore */ storePath
    )) as typeof import('../../src/guest/guest-store')
    const { upsertGuestPlace } = (await import(
      /* @vite-ignore */ modelPath
    )) as typeof import('../../src/guest/guest-trip')
    const { placeValues, draftPlace } = (await import(
      /* @vite-ignore */ editorPath
    )) as typeof import('../../src/places/PlaceEditor')
    const day = Date.UTC(2026, 11, 4) / 86400000
    const location = { lat: 23, lng: 120 }
    let trip = storeNewGuestTrip({
      name: '自己的救援',
      destination: '台南',
      startDay: day,
      endDay: day,
      timeZone: 'Asia/Taipei',
      coverUrl: '',
      description: '',
    })
    const park = placeValues(draftPlace({ name: '自己的公園', location }))
    park.hours.fri = [[600, 720]]
    trip = saveGuestTrip(trip.localId, trip.revision, upsertGuestPlace(trip, 'park', park))
    const original = {
      ...trip.days[0].draft,
      items: [
        {
          id: 'done',
          kind: 'fixed' as const,
          name: '已完成早餐',
          location,
          placeId: null,
          start: 540,
          minutes: 30,
          opening: null,
          completed: true,
        },
        {
          id: 'park-visit',
          kind: 'visit' as const,
          name: '自己的公園',
          location,
          placeId: 'park',
          start: 600,
          minutes: 30,
          opening: [[600, 720]] as [number, number][],
        },
        {
          id: 'reserved',
          kind: 'fixed' as const,
          name: '已訂午餐',
          location,
          placeId: null,
          start: 720,
          minutes: 30,
          opening: null,
        },
      ],
    }
    trip = saveGuestTrip(trip.localId, trip.revision, {
      ...trip,
      days: [{ day, revision: 1, draft: original }],
    })
    const context = { day, timeZone: 'Asia/Taipei', now: 580, location }
    const preview = previewGuestRescue(
      trip.localId,
      trip.revision,
      { kind: 'rain', itemIds: ['park-visit'], until: 660 },
      context,
      new Set(['park-visit']),
    )
    const untouched = readGuestTrip()!
    const applied = applyGuestRescue(trip.localId, day, preview.id)
    const again = applyGuestRescue(trip.localId, day, preview.id)
    const stale = previewGuestRescue(
      applied.localId,
      applied.revision,
      { kind: 'delay', availableAt: 600 },
      context,
      new Set(['park-visit']),
    )
    const newer = saveGuestTrip(applied.localId, applied.revision, {
      ...applied,
      settings: { ...applied.settings, description: '更新過的來源' },
    })
    let rejected = ''
    try {
      applyGuestRescue(newer.localId, day, stale.id)
    } catch (cause) {
      rejected = (cause as Error).message
    }
    return {
      untouched: untouched.days[0].draft,
      after: applied.days[0],
      history: applied.rescueHistory,
      duplicateRevision: again.revision,
      appliedRevision: applied.revision,
      rejected,
      current: readGuestTrip(),
      original,
    }
  })
  expect(result.untouched).toEqual(result.original)
  expect(result.after.draft.items[0]).toEqual(result.original.items[0])
  expect(result.after.draft.items.find(({ id }) => id === 'reserved')?.start).toBe(720)
  expect(result.after.draft.items.find(({ id }) => id === 'park-visit')?.start).toBe(660)
  expect(result.history).toHaveLength(1)
  expect(result.duplicateRevision).toBe(result.appliedRevision)
  expect(result.rejected).toContain('新版')
  expect(result.current?.rescueHistory).toHaveLength(1)
  await page.reload()
  await page.getByRole('button', { name: '每日行程', exact: true }).click()
  await page.getByRole('button', { name: '行程救援', exact: true }).click()
  const rescue = page.getByRole('region', { name: '行程救援', exact: true })
  await expect(rescue).toBeVisible()
  await expect(rescue.getByRole('button', { name: '關閉救援', exact: true })).toBeVisible()
  await rescue.getByText('進階設定', { exact: true }).click()
  await rescue.getByLabel('目前時間', { exact: true }).fill('09:40')
  await rescue.getByLabel('目前位置', { exact: true }).selectOption('manual')
  await rescue.getByLabel('目前緯度', { exact: true }).fill('23')
  await rescue.getByLabel('目前經度', { exact: true }).fill('120')
  await rescue.getByRole('radio', { name: '突然下雨', exact: true }).check()
  await rescue.getByRole('group', { name: '受影響景點', exact: true })
    .getByRole('checkbox', { name: '自己的公園', exact: true }).check()
  await rescue.getByLabel('雨勢影響至', { exact: true }).fill('11:00')
  await rescue.getByRole('button', { name: '重新規劃行程', exact: true }).click()
  await expect(rescue.getByText('已產生剩餘行程草稿。')).toBeVisible()
  for (const kind of ['closure', 'cancel']) {
    await rescue.getByRole('radio', { name: kind === 'closure' ? '臨時休館' : '取消可調整項目', exact: true }).check()
    await rescue.getByRole('button', { name: '重新規劃行程', exact: true }).click()
    await rescue.getByText('景點變動與原因', { exact: true }).click()
    await expect(
      rescue
        .getByRole('list', { name: '救援差異' })
        .getByRole('listitem')
        .filter({ hasText: '自己的公園' }),
    ).toContainText('移除')
  }
  await rescue.getByRole('radio', { name: '交通時間增加', exact: true }).check()
  await rescue.getByLabel('延誤路段終點', { exact: true }).selectOption('park-visit')
  await rescue.getByLabel('更新後交通分鐘', { exact: true }).fill('40')
  await rescue.getByRole('button', { name: '重新規劃行程', exact: true }).click()
  await expect(rescue.getByRole('list', { name: '調整後行程' })).toContainText('手動交通 40 分鐘')
  await rescue.getByRole('radio', { name: '行程延誤', exact: true }).check()
  await rescue.getByLabel('延誤分鐘數', { exact: true }).fill('20')
  await rescue.getByRole('button', { name: '重新規劃行程', exact: true }).click()
  await expect(rescue.getByText(/重排起點 10:00/u)).toBeVisible()
  await rescue.getByRole('radio', { name: '提前結束', exact: true }).check()
  await rescue.getByLabel('目前時間', { exact: true }).fill('11:10')
  await rescue.getByLabel('實際結束時間', { exact: true }).fill('11:05')
  await rescue.getByRole('button', { name: '重新規劃行程', exact: true }).click()
  await expect(rescue.getByText(/重排起點 11:05/u)).toBeVisible()
  await expect(rescue.getByRole('list', { name: '調整後行程' })).toContainText(
    '12:00–12:30 · 已訂午餐',
  )
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot({
    path: `.scratch/t21-rescue-${testInfo.project.name}.png`,
    fullPage: true,
  })
  await rescue.getByRole('button', { name: '套用新行程', exact: true }).click()
  await expect(page.getByText('已套用本機救援行程。', { exact: true })).toBeVisible()
  await page.getByText('本機救援歷史', { exact: true }).click()
  await expect(
    page.getByRole('list', { name: '本機救援歷史紀錄' }).getByRole('heading'),
  ).toHaveCount(2)
  await page.getByRole('button', { name: '編輯本機行程', exact: true }).click()
  await expect(page.getByLabel('已完成早餐的開始時間', { exact: true })).toBeDisabled()
  await expect(page.getByLabel('自己的公園的開始時間', { exact: true })).toBeDisabled()
  expect(firebase).toEqual([])
})

test('儲存空間拒絕時救援日程與歷史均不變，重試可恢復；已完成項目不能刪改', async ({ page }) => {
  await page.goto('/guest')
  const result = await page.evaluate(async () => {
    const path = '/src/guest/guest-store.ts'
    const api = (await import(
      /* @vite-ignore */ path
    )) as typeof import('../../src/guest/guest-store')
    const day = Date.UTC(2026, 11, 4) / 86400000
    let trip = api.storeNewGuestTrip({
      name: '保存失敗驗收',
      destination: '台南',
      startDay: day,
      endDay: day,
      timeZone: 'Asia/Taipei',
      coverUrl: '',
      description: '',
    })
    const location = { lat: 23, lng: 120 }
    trip = api.saveGuestTrip(trip.localId, trip.revision, {
      ...trip,
      days: [
        {
          day,
          revision: 1,
          draft: {
            ...trip.days[0].draft,
            items: [
              {
                id: 'done',
                name: '已完成集合',
                kind: 'fixed',
                placeId: null,
                location,
                start: 540,
                minutes: 30,
                opening: null,
                completed: true,
              },
              {
                id: 'reserved',
                name: '未來預約',
                kind: 'fixed',
                placeId: null,
                location,
                start: 720,
                minutes: 30,
                opening: null,
              },
            ],
          },
        },
      ],
    })
    let immutable = ''
    try {
      api.saveGuestTrip(trip.localId, trip.revision, {
        ...trip,
        days: [
          {
            ...trip.days[0],
            revision: 2,
            draft: { ...trip.days[0].draft, items: trip.days[0].draft.items.slice(1) },
          },
        ],
      })
    } catch (cause) {
      immutable = (cause as Error).message
    }
    const preview = api.previewGuestRescue(
      trip.localId,
      trip.revision,
      { kind: 'delay', availableAt: 600 },
      { day, timeZone: 'Asia/Taipei', now: 580, location },
      new Set(),
    )
    const originalSetItem = Storage.prototype.setItem
    let failure = ''
    try {
      Storage.prototype.setItem = function () {
        throw new DOMException('空間不足', 'QuotaExceededError')
      }
      api.applyGuestRescue(trip.localId, day, preview.id)
    } catch (cause) {
      failure = (cause as Error).message
    } finally {
      Storage.prototype.setItem = originalSetItem
    }
    const retained = api.readGuestTrip()
    const retried = api.applyGuestRescue(trip.localId, day, preview.id)
    return { trip, immutable, failure, retained, retried }
  })
  expect(result.immutable).toContain('不可修改')
  expect(result.failure).toContain('原資料仍保留')
  expect(result.retained).toEqual(result.trip)
  expect(result.retried.rescueHistory).toHaveLength(1)
  expect(result.retried.days[0].draft.items[0]).toEqual(result.trip.days[0].draft.items[0])
})
