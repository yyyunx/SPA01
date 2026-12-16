import { expect, test } from '@playwright/test'
import { createAccount, loginAs } from './account-fixture'

test('拖曳與按鈕鍵盤調整使用相同草稿，發布後順序可恢復', async ({
  page,
  request,
  isMobile,
  browserName,
}, testInfo) => {
  test.setTimeout(60000)
  const account = await createAccount(request)
  await page.route('https://tiles.openfreemap.org/**', (route) => route.abort())
  await page.goto('/trips')
  await loginAs(page, account)
  await page.getByRole('button', { name: '建立旅程', exact: true }).click()
  await page.getByLabel('旅程名稱', { exact: true }).fill('拖曳編排驗收')
  await page.getByLabel('目的地', { exact: true }).fill('台南')
  await page.getByLabel('開始日期', { exact: true }).fill('2026-12-04')
  await page.getByLabel('結束日期', { exact: true }).fill('2026-12-04')
  await page.getByRole('button', { name: '儲存旅程', exact: true }).click()
  await expect(page.getByRole('heading', { name: '拖曳編排驗收' })).toBeVisible({
    timeout: 25000,
  })
  await page.evaluate(async () => {
    const firestorePath = '/src/lib/firestore.ts'
    const firebasePath = '/src/lib/firebase.ts'
    const dayPath = '/src/scheduling/day-store.ts'
    const placePath = '/src/places/place-store.ts'
    const { getTripFirestore } = (await import(
      firestorePath
    )) as typeof import('../../src/lib/firestore')
    const { getFirebaseServices } = (await import(
      firebasePath
    )) as typeof import('../../src/lib/firebase')
    const { newDay, saveDay } = (await import(
      dayPath
    )) as typeof import('../../src/scheduling/day-store')
    const { savePlace } = (await import(
      placePath
    )) as typeof import('../../src/places/place-store')
    const db = getTripFirestore()
    const uid = getFirebaseServices().auth.currentUser!.uid
    const id = new URL(location.href).pathname.split('/').at(-1)!
    const items = []
    for (const [placeId, name] of [
      ['a', '公園散步'],
      ['b', '街區展館'],
    ]) {
      const location = { lat: 23, lng: 120 }
      await savePlace(db, id, uid, placeId, {
        name,
        location,
        category: 'culture',
        stayMinutes: 30,
        notes: '',
        sourceUrl: '',
        hours: { mon: null, tue: null, wed: null, thu: null, fri: null, sat: null, sun: null },
      })
      items.push({
        id: placeId,
        placeId,
        name,
        location,
        kind: 'visit' as const,
        minutes: 30,
        start: null,
        opening: null,
      })
    }
    await saveDay(db, id, Math.floor(Date.UTC(2026, 11, 4) / 86400000), 'Asia/Taipei', 0, {
      ...newDay(),
      items,
    })
  })
  await page.getByRole('button', { name: '每日行程', exact: true }).click()
  await page.getByRole('button', { name: '編輯當日行程', exact: true }).click()
  const timeline = page.getByRole('list', { name: '當日時間軸' })
  const handle = page.getByRole('button', { name: '拖曳排序公園散步', exact: true })
  await expect(handle).toBeVisible({ timeout: 6000 })
  const target = timeline.getByRole('listitem').filter({ hasText: '街區展館' })
  const names = timeline.getByRole('heading', { level: 3 })
  const trace = process.env.TRIPSYNC_DRAG_TRACE
  if (trace) {
    await page.evaluate(() => {
      for (const type of ['pointerdown', 'gotpointercapture', 'pointerup', 'pointercancel', 'lostpointercapture', 'dragstart']) {
        document.addEventListener(type, (event) => {
          const target = event.target instanceof Element ? event.target : null
          console.log('grading-pointer ' + JSON.stringify({
            type, label: target?.closest('button')?.getAttribute('aria-label'),
            tag: target?.tagName, row: target?.closest('[data-order-item]')?.getAttribute('data-order-item'),
            scrollY, pointer: event instanceof PointerEvent ? [event.clientX, event.clientY] : [],
          }))
        }, true)
      }
    })
    page.on('console', (event) => {
      if (event.text().startsWith('grading-pointer')) console.log(event.text())
    })
  }
  async function gesture(cancel: boolean) {
    await handle.scrollIntoViewIfNeeded()
    const start = (await handle.boundingBox())!
    if (isMobile) {
      const session = await page.context().newCDPSession(page)
      const x = start.x + start.width / 2
      const y = start.y + start.height / 2
      await session.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x, y }],
      })
      await page.waitForTimeout(360)
      let targetVisible = false
      for (let step = 1; step <= 32; step++) {
        const box = (await target.boundingBox())!
        const endY = Math.min(
          page.viewportSize()!.height - 18,
          box.y + Math.min(35, box.height / 2),
        )
        await session.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ x, y: Math.max(y + 10, endY) }],
        })
        if (box.y < page.viewportSize()!.height - 55) {
          targetVisible = true
          break
        }
        await page.waitForTimeout(60)
      }
      expect(targetVisible).toBe(true)
      await expect(target).toHaveAttribute('data-order-target', 'true')
      await session.send('Input.dispatchTouchEvent', {
        type: cancel ? 'touchCancel' : 'touchEnd',
        touchPoints: [],
      })
      await session.detach()
    } else {
      await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2)
      await page.mouse.down()
      await target.scrollIntoViewIfNeeded()
      const end = (await target.boundingBox())!
      await page.mouse.move(end.x + end.width / 2, end.y + 30, { steps: 12 })
      if (trace) {
        const position = { x: end.x + end.width / 2, y: end.y + 30 }
        const hit = await page.evaluate(({ x, y }) => ({
          x, y, scrollY, height: innerHeight,
          row: document.elementFromPoint(x, y)?.closest('[data-order-item]')?.getAttribute('data-order-item'),
          highlight: document.querySelector('[data-order-target="true"]')?.getAttribute('data-order-item'),
        }), position)
        console.log(JSON.stringify({ cancel, start, end, hit, currentTarget: await target.boundingBox() }))
        await page.screenshot({ path: `.scratch/grading-drag-${trace}-${cancel}.png` })
      }
      await expect(target).toHaveAttribute('data-order-target', 'true')
      if (cancel) await page.keyboard.press('Escape')
      await page.mouse.up()
    }
  }
  if (!isMobile || browserName === 'chromium') {
    await gesture(true)
    await expect(target).toHaveAttribute('data-order-target', 'false')
    await expect(names).toHaveText(['公園散步', '街區展館'])
    await gesture(false)
  } else {
    testInfo.annotations.push({ type: '觸控範圍', description: '原生觸控手勢由手機 Chromium 驗證' })
    await handle.press('ArrowDown')
  }
  await expect(names).toHaveText(['街區展館', '公園散步'])
  const more = page.getByLabel('更多操作（公園散步）', { exact: true })
  await more.press('Enter')
  await page.keyboard.press('Tab')
  await expect(page.getByLabel('公園散步的停留分鐘', { exact: true })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(more).toBeFocused()
  await expect(page.getByRole('button', { name: '上移公園散步', exact: true })).toBeHidden()
  await more.press('Enter')
  await page.getByRole('button', { name: '上移公園散步', exact: true }).press('Enter')
  await expect(names).toHaveText(['公園散步', '街區展館'])
  await more.click()
  await page.getByRole('button', { name: '下移公園散步', exact: true }).click()
  await expect(names).toHaveText(['街區展館', '公園散步'])
  await handle.focus()
  await page.keyboard.press('ArrowUp')
  await expect(names).toHaveText(['公園散步', '街區展館'])
  await page.keyboard.press('ArrowDown')
  await expect(names).toHaveText(['街區展館', '公園散步'])
  await expect(handle).toBeFocused()
  await page.screenshot({
    path: '.scratch/t12-' + testInfo.project.name + '-editing.png',
    fullPage: true,
  })
  await page.getByRole('button', { name: '儲存共用行程', exact: true }).click()
  await expect(page.getByText('已儲存共用行程。', { exact: true })).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: '每日行程', exact: true }).click()
  await expect(timeline).toBeVisible({ timeout: 15000 })
  await expect(names).toHaveText(['街區展館', '公園散步'])
  await page.screenshot({
    path: '.scratch/t12-' + testInfo.project.name + '.png',
    fullPage: true,
  })
})
