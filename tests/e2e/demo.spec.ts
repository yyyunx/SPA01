import { readFile } from 'node:fs/promises'
import { expect, test as base } from '@playwright/test'

const test = base.extend<{ firebaseRequests: void }>({
  firebaseRequests: [
    async ({ context }, use) => {
      const requests: string[] = []
      context.on('request', (request) => {
        if (
          /firestore\.googleapis|identitytoolkit|securetoken|127\.0\.0\.1:(8080|9099)/u.test(
            request.url(),
          )
        )
          requests.push(new URL(request.url()).origin)
      })
      await use(undefined)
      expect(requests).toEqual([])
    },
    { auto: true },
  ],
})

test('首頁一鍵進入清楚標示的本機虛構示範，可投票且重新整理續用，沒有 Firebase 呼叫', async ({
  page,
}) => {
  await page.route('https://tiles.openfreemap.org/**', (route) => route.abort())
  await page.goto('/')
  await page.getByRole('link', { name: '一鍵體驗完整高雄旅程', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: '高雄港都三天兩夜好友之旅', exact: true }),
  ).toBeVisible()
  await expect(page.getByText('虛構示範・免登入', { exact: true })).toBeVisible()
  const help = page.getByText('示範說明', { exact: true })
  const storage = page.getByText(/修改只保存在此瀏覽器/u)
  await expect(storage).not.toBeVisible()
  await help.focus()
  await page.keyboard.press('Enter')
  await expect(storage).toBeVisible()
  await expect(page.getByText(/旅伴、投票、訂位、支出與還款皆為虛構/u)).toBeVisible()
  await expect(page.getByRole('link', { name: '開啟私人旅程' })).toHaveAttribute('href', '/trips')
  await help.click()
  await expect(storage).not.toBeVisible()
  await page.getByRole('button', { name: '景點收藏', exact: true }).click()
  await expect(
    page.getByRole('list', { name: '已收藏示範景點' }).getByRole('listitem'),
  ).toHaveCount(40)
  const lighthouse = page
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { name: '高雄燈塔(旗津旗后燈塔)', exact: true }) })
  const lighthouseSearch = new URL('https://www.google.com/maps/search/?api=1')
  lighthouseSearch.searchParams.set('query', '高雄燈塔(旗津旗后燈塔),高雄市旗津區旗下巷34號')
  await expect(lighthouse.getByRole('link', { name: '在 Google Maps 查看景點' })).toHaveAttribute(
    'href',
    lighthouseSearch.href,
  )
  await expect(lighthouse.getByRole('link', { name: /Google Maps/u })).toHaveCount(1)
  await expect(lighthouse.getByRole('link', { name: '景點來源' })).toHaveAttribute(
    'href',
    'https://khh.travel/zh-tw/attractions/detail/119/',
  )
  await expect(lighthouse).toContainText('戶外')
  await lighthouse.getByText('查看營業時間').click()
  await expect(lighthouse.getByText('10:00–21:00').first()).toBeVisible()
  await expect(lighthouse.getByText('2 票', { exact: true })).toBeVisible()
  await lighthouse.getByRole('button', { name: '撤回投票', exact: true }).click()
  await expect(lighthouse.getByText('1 票', { exact: true })).toBeVisible()
  await expect(page.getByLabel('搜尋示範景點', { exact: true })).toBeVisible()
  await page.getByLabel('搜尋示範景點', { exact: true }).fill('洲仔')
  await expect(
    page.getByRole('button', { name: '已收藏 洲仔濕地公園', exact: true }),
  ).toBeDisabled()
  await page
    .getByRole('list', { name: '已收藏示範景點' })
    .getByRole('button', { name: '移出收藏', exact: true })
    .click()
  await page.getByRole('button', { name: '收藏 洲仔濕地公園', exact: true }).click()
  await expect(
    page
      .getByRole('list', { name: '已收藏示範景點' })
      .getByRole('heading', { name: '洲仔濕地公園', exact: true }),
  ).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: '景點收藏', exact: true }).click()
  await expect(lighthouse.getByText('1 票', { exact: true })).toBeVisible()
})

test('本機儲存遭瀏覽器拒絕時顯示原因，不假裝建立可保存的示範', async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(window, 'indexedDB', {
      get() {
        throw new DOMException('Storage access denied', 'SecurityError')
      },
    }),
  )
  await page.goto('/demo')
  await expect(page.getByRole('alert')).toContainText('此瀏覽器無法使用本機示範儲存空間')
  await expect(page.getByRole('button', { name: '重新讀取示範', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '智慧排程', exact: true })).toHaveCount(0)
})

test('Flagship 的三方案、六事件入口及虛構還款可直接操作，重讀後保留', async ({ page }) => {
  await page.goto('/demo')
  await expect(
    page.getByRole('combobox', { name: '體驗旅伴偏好' }).getByRole('option'),
  ).toHaveCount(5)
  await page.getByRole('button', { name: '智慧排程', exact: true }).click()
  await expect(page.getByRole('region', { name: '方案比較' }).getByRole('radio')).toHaveCount(3)
  await page.getByText('四法比較與方法說明', { exact: true }).click()
  const baselines = page.getByRole('region', { name: '四法同輸入比較', exact: true })
  for (const method of [
    '人工原序',
    'Nearest Neighbor',
    'Greedy Insertion',
    'Greedy Insertion + Local Search',
  ]) {
    await expect(baselines.getByRole('heading', { name: method, exact: true })).toBeVisible()
  }
  await page.getByRole('button', { name: '12月5日', exact: true }).click()
  await page.getByRole('button', { name: '行程救援', exact: true }).click()
  const rescue = page.getByRole('region', { name: '行程救援', exact: true })
  await expect(rescue.getByRole('radio')).toHaveCount(6)
  await expect(rescue.getByRole('button', { name: '使用裝置定位' })).toHaveCount(0)
  await expect(rescue.getByLabel('模擬時間', { exact: true })).toBeHidden()
  await expect(rescue.getByText('延誤後可用時間', { exact: false })).toContainText('10:30')
  await rescue.getByRole('radio', { name: '突然下雨', exact: true }).check()
  await expect(page.getByLabel('雨勢影響至', { exact: true })).toHaveValue('19:00')
  await page
    .getByRole('group', { name: '受影響景點', exact: true })
    .getByRole('checkbox', { name: '西子灣風景區', exact: true })
    .check()
  await page.getByRole('button', { name: '重新規劃行程', exact: true }).click()
  await page.getByRole('button', { name: '套用新行程', exact: true }).click()
  const day = page.getByRole('list', { name: '示範當日時間軸' })
  await expect(day).toContainText('西子灣午餐')
  await expect(day.getByRole('listitem').filter({ hasText: '國立中山大學' })).toContainText(
    '已完成',
  )
  await expect(day.getByRole('heading', { name: '西子灣風景區', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: '12月6日', exact: true }).click()
  for (const name of ['旗津老街（廟前路）', '高雄燈塔(旗津旗后燈塔)', '旗後砲台']) {
    await expect(day.getByRole('heading', { name, exact: true })).toBeVisible()
  }
  await page.reload()
  await page.getByRole('button', { name: '旅費分帳', exact: true }).click()
  await expect(page.getByRole('region', { name: '示範個人預算' })).toBeVisible()
  const repayments = page.getByRole('region', { name: '虛構還款與結清' })
  await expect(repayments).toContainText('待確認（虛構）')
  await repayments.getByRole('button', { name: '以此虛構收款人確認（本機）' }).click()
  await expect(
    repayments.getByRole('button', { name: '以此虛構收款人確認（本機）' }),
  ).toHaveCount(0)
  await page.getByRole('combobox', { name: '體驗旅伴偏好' }).selectOption('demo-e')
  await expect(repayments).toContainText('目前結清')
})

test('舊台南資料可備份，高雄重設隔離舊版本與訪客資料', async ({ page }) => {
  await page.goto('/')
  const legacy = {
    schema: 2,
    kind: 'fictional-demo',
    revision: 8,
    votes: [{ placeId: 'demo-place-674', voterId: 'demo-a' }],
  }
  await page.evaluate(async (snapshot) => {
    sessionStorage.setItem('tripsync-custom-guest-v1', '未修改的訪客內容')
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('tripsync-fictional-demo-v2', 1)
      request.onupgradeneeded = () => request.result.createObjectStore('demo')
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const db = request.result
        const transaction = db.transaction('demo', 'readwrite')
        transaction.objectStore('demo').put(snapshot, 'trip')
        transaction.oncomplete = () => {
          db.close()
          resolve()
        }
        transaction.onerror = () => reject(transaction.error)
      }
    })
  }, legacy)
  await page.goto('/demo')
  await expect(page.getByRole('status').filter({ hasText: '舊台南示範可備份' })).toBeVisible()
  await page.getByText('示範說明', { exact: true }).click()
  await expect(page.getByText('舊台南示範仍保存在這個瀏覽器。')).toBeVisible()
  await page.getByRole('button', { name: '重設虛構示範', exact: true }).click()
  await page.getByRole('button', { name: '確認重設示範', exact: true }).click()
  await expect(page.getByText('虛構示範已重設。', { exact: true })).toBeVisible()
  const saving = page.waitForEvent('download')
  await page.getByRole('button', { name: '下載舊台南示範備份' }).click()
  const transfer = await saving
  expect(transfer.suggestedFilename()).toBe('tripsync-tainan-demo-backup.json')
  expect(JSON.parse(await readFile(await transfer.path(), 'utf8'))).toEqual([
    { version: 2, trip: legacy },
  ])
  await expect(page.getByRole('list', { name: '示範當日時間軸' })).toContainText('駁二藝術特區')
  expect(await page.evaluate(() => sessionStorage.getItem('tripsync-custom-guest-v1'))).toBe(
    '未修改的訪客內容',
  )
})

test('建立獨立示範旅程後可搜尋景點與新增行程項目，重設涵蓋兩份示範', async ({ page }) => {
  await page.route('https://tiles.openfreemap.org/**', (route) => route.abort())
  const firebaseRequests: string[] = []
  page.on('request', (request) => {
    if (/firestore\.googleapis|identitytoolkit|securetoken|127\.0\.0\.1:(8080|9099)/u.test(request.url()))
      firebaseRequests.push(request.url())
  })
  await page.goto('/demo')
  await page.evaluate(() => sessionStorage.setItem('tripsync-custom-guest-v1', '訪客資料保留'))
  await page.goto('/demo/new')
  await page.getByLabel('旅程名稱', { exact: true }).fill('高雄一日遊')
  await page.getByLabel('目的地', { exact: true }).fill('高雄')
  await page.getByLabel('開始日期', { exact: true }).fill('2026-12-17')
  await page.getByLabel('結束日期', { exact: true }).fill('2026-12-17')
  await page.getByRole('button', { name: '儲存旅程', exact: true }).click()
  await expect(page.getByRole('heading', { name: '高雄一日遊', exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: '登入並預覽匯入' })).toHaveCount(0)
  await page.getByRole('button', { name: '新增景點', exact: true }).click()
  await page.getByLabel('景點名稱', { exact: true }).fill('蓮池潭')
  await page.getByRole('button', { name: '搜尋', exact: true }).click()
  const candidate = page.getByRole('list', { name: '景點搜尋候選' }).getByRole('listitem')
    .filter({ hasText: '蓮池潭風景區' })
  await candidate.getByRole('button', { name: '使用此景點' }).click()
  await page.getByRole('button', { name: '儲存景點', exact: true }).click()
  const collection = page.getByRole('list', { name: '本機景點收藏' })
  await collection.getByRole('link', { name: '編輯景點', exact: true }).click()
  await expect(page).toHaveURL(/\/demo\/new\/places\/[^/]+\/edit$/u)
  await expect(page.getByLabel('景點名稱', { exact: true })).toHaveValue('蓮池潭風景區')
  await page.getByRole('button', { name: '取消', exact: true }).click()
  await page.getByRole('button', { name: '每日行程', exact: true }).click()
  await page.getByRole('button', { name: '編輯示範行程', exact: true }).click()
  await page.getByRole('combobox', { name: '選擇收藏景點', exact: true })
    .selectOption({ label: '蓮池潭風景區' })
  await page.getByRole('button', { name: '加入時間軸', exact: true }).click()
  await page.getByRole('button', { name: '儲存示範行程', exact: true }).click()
  const timeline = page.getByRole('list', { name: '示範當日時間軸' })
  await expect(timeline).toContainText('蓮池潭風景區')
  await page.reload()
  await page.getByRole('button', { name: '每日行程', exact: true }).click()
  await expect(timeline).toContainText('蓮池潭風景區')
  await page.getByRole('link', { name: '回到高雄示範', exact: true }).click()
  await expect(timeline.getByRole('listitem')).toHaveCount(5)
  await expect(timeline).not.toContainText('蓮池潭風景區')
  await page.getByText('示範說明', { exact: true }).click()
  await page.getByRole('button', { name: '重設虛構示範', exact: true }).click()
  await page.getByRole('button', { name: '確認重設示範', exact: true }).click()
  await expect(page.getByText('虛構示範已重設。', { exact: true })).toBeVisible()
  await page.goto('/demo/new')
  await expect(page.getByLabel('旅程名稱', { exact: true })).toBeEmpty()
  expect(await page.evaluate(() => sessionStorage.getItem('tripsync-custom-guest-v1'))).toBe('訪客資料保留')
  expect(firebaseRequests).toEqual([])
})

test('高雄示範可搜尋新增景點、編輯、排入行程後移除', async ({ page }) => {
  await page.route('https://tiles.openfreemap.org/**', (route) => route.abort())
  await page.goto('/demo')
  await expect(page.getByRole('button', { name: '新增行程', exact: true })).toHaveCount(0)
  const places = page.getByRole('button', { name: '景點收藏', exact: true })
  await places.click()
  await page.getByRole('button', { name: '新增景點', exact: true }).click()
  await page.getByLabel('景點名稱', { exact: true }).fill('電影館')
  await page.getByRole('button', { name: '搜尋', exact: true }).click()
  const name = '高雄市立電影館'
  await page.getByRole('list', { name: '景點搜尋候選' }).getByRole('listitem')
    .filter({ has: page.getByText(name, { exact: true }) })
    .getByRole('button', { name: '使用此景點' }).click()
  await expect(page.getByRole('region', { name: '景點位置' })).toContainText('高雄市鹽埕區河西路10號')
  await page.getByLabel('停留分鐘', { exact: true }).fill('15')
  await page.getByRole('button', { name: '儲存景點', exact: true }).click()
  const card = page.getByRole('list', { name: '已收藏示範景點' }).getByRole('listitem')
    .filter({ has: page.getByRole('heading', { name, exact: true }) })
  await expect(card).toContainText('停留 15 分鐘')
  await card.getByRole('button', { name: '編輯景點', exact: true }).click()
  await page.getByLabel('停留分鐘', { exact: true }).fill('16')
  await page.getByRole('button', { name: '儲存景點', exact: true }).click()
  await expect(card).toContainText('停留 16 分鐘')

  await page.getByRole('button', { name: '每日行程', exact: true }).click()
  await page.getByText('調整排程候選', { exact: false }).click()
  await expect(page.getByRole('checkbox', { name, exact: true })).toBeChecked()
  await page.getByRole('button', { name: '編輯示範行程', exact: true }).click()
  await page.getByRole('combobox', { name: '選擇收藏景點', exact: true }).selectOption({ label: name })
  await page.getByRole('button', { name: '加入時間軸', exact: true }).click()
  const editingRow = page.locator('[data-order-item]').filter({ hasText: name })
  await expect(editingRow.getByText('自動安排', { exact: true })).toBeVisible()
  await expect(editingRow.getByLabel(name + '的開始時間', { exact: true })).toBeVisible()
  await expect(editingRow.getByText(name + '的開始時間', { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: '儲存示範行程', exact: true }).click()
  const timeline = page.getByRole('list', { name: '示範當日時間軸' })
  await expect(timeline.getByRole('heading', { name, exact: true })).toBeVisible()
  await page.reload()
  await expect(timeline.getByRole('heading', { name, exact: true })).toBeVisible()
  await places.click()
  await expect(card.getByRole('button', { name: '移出收藏', exact: true })).toBeDisabled()

  await page.getByRole('button', { name: '每日行程', exact: true }).click()
  await page.getByRole('button', { name: '編輯示範行程', exact: true }).click()
  await editingRow.getByLabel(`更多操作（${name}）`, { exact: true }).click()
  await editingRow.getByRole('button', { name: '移除項目', exact: true }).click()
  await page.getByRole('button', { name: '儲存示範行程', exact: true }).click()
  await places.click()
  await card.getByRole('button', { name: '移出收藏', exact: true }).click()
  await expect(card).toHaveCount(0)
})

test('虛構三日旅程可預覽公平方案再套用，第二天手動管理後保留', async ({ page }) => {
  await page.route('https://tiles.openfreemap.org/**', (route) => route.abort())
  await page.goto('/demo')
  await page.getByRole('button', { name: '智慧排程', exact: true }).click()
  const comparison = page.getByRole('region', { name: '方案比較' })
  await expect(comparison.getByRole('radio').first()).toBeChecked()
  await expect(page.getByRole('region', { name: '團體公平性' })).toBeVisible()
  const before = page.getByRole('list', { name: '示範當日時間軸' })
  await expect(before.getByRole('heading', { name: '鹽埕市場午餐（虛構訂位）' })).toBeVisible()
  await page.getByRole('button', { name: '套用示範草稿', exact: true }).click()
  await expect(page.getByText('已儲存於此瀏覽器。', { exact: true })).toBeVisible()
  await expect(before).toContainText('12:00')
  await page.getByRole('button', { name: '12月5日', exact: true }).click()
  await page.getByRole('button', { name: '編輯示範行程', exact: true }).click()
  await page.getByText('新增固定活動', { exact: true }).click()
  await page.getByLabel('固定活動名稱', { exact: true }).fill('第二天集合（虛構）')
  await page.getByLabel('固定開始時間', { exact: true }).fill('18:45')
  await page.getByLabel('活動分鐘', { exact: true }).fill('10')
  await page
    .getByRole('combobox', { name: '活動位置', exact: true })
    .selectOption({ label: '舊打狗驛故事館' })
  await page.getByRole('button', { name: '加入固定活動', exact: true }).click()
  await page.getByRole('button', { name: '儲存示範行程', exact: true }).click()
  await expect(before.getByRole('heading', { name: '第二天集合（虛構）' })).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: '12月5日', exact: true }).click()
  await expect(before.getByRole('heading', { name: '第二天集合（虛構）' })).toBeVisible()
})

test('示範支出使用相同整數分帳，儲存前不計入摘要，重新整理仍可核對', async ({ page }) => {
  await page.goto('/demo')
  await page.getByRole('button', { name: '旅費分帳', exact: true }).click()
  const selectedTab = page.getByRole('button', { name: '旅費分帳', exact: true })
  await selectedTab.hover()
  const contrast = await selectedTab.evaluate((element) => {
    const luminance = (color: string) => {
      const rgb = color
        .match(/\d+/gu)!
        .slice(0, 3)
        .map((value) => Number(value) / 255)
        .map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4))
      return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722
    }
    const style = getComputedStyle(element)
    const text = luminance(style.color),
      background = luminance(style.backgroundColor)
    return (Math.max(text, background) + 0.05) / (Math.min(text, background) + 0.05)
  })
  expect(contrast).toBeGreaterThanOrEqual(4.5)
  const dashboard = page.getByRole('region', { name: '旅費摘要' })
  await expect(dashboard.getByRole('group', { name: '支出合計', exact: true })).toContainText(
    'TWD 11,070.00',
  )
  await expect(dashboard.getByRole('group', { name: '預算剩餘', exact: true })).toContainText(
    'TWD 1,430.00',
  )
  await page.getByRole('button', { name: '新增虛構支出', exact: true }).click()
  await page.getByLabel('支出名稱', { exact: true }).fill('咖啡（虛構）')
  await page.getByLabel('支出金額', { exact: true }).fill('300.01')
  await expect(dashboard.getByRole('group', { name: '支出合計', exact: true })).toContainText(
    'TWD 11,070.00',
  )
  await page.getByRole('button', { name: '儲存虛構支出', exact: true }).click()
  await expect(dashboard.getByRole('group', { name: '支出合計', exact: true })).toContainText(
    'TWD 11,370.01',
  )
  await page.reload()
  await page.getByRole('button', { name: '旅費分帳', exact: true }).click()
  await expect(dashboard.getByRole('group', { name: '支出合計', exact: true })).toContainText(
    'TWD 11,370.01',
  )
  await expect(dashboard.getByRole('region', { name: '旅伴帳務表' })).toContainText(
    'TWD 1,464.83',
  )
})

test('另一個分頁更新示範時，行程救援會載入最新版', async ({ page, context }) => {
  await context.route('https://tiles.openfreemap.org/**', (route) => route.abort())
  await page.goto('/demo')
  await expect(page.getByRole('button', { name: '行程救援', exact: true })).toBeVisible()

  const second = await context.newPage()
  await second.goto('/demo')
  await second.getByRole('button', { name: '景點收藏', exact: true }).click()
  const vote = second.getByRole('button', { name: '投一票', exact: true }).first()
  await vote.click()
  await expect(second.getByText('已儲存於此瀏覽器。', { exact: true })).toBeVisible()

  await page.bringToFront()
  await page.getByRole('button', { name: '行程救援', exact: true }).click()
  const rescue = page.getByRole('region', { name: '行程救援', exact: true })
  await expect(rescue.getByRole('radio')).toHaveCount(6)
  await expect(rescue.getByRole('alert')).toHaveCount(0)
  await expect(rescue.getByRole('button', { name: '重新規劃行程', exact: true })).toBeEnabled()
})

test('示範重設須確認，舊分頁的排程不能覆寫重設後的新樣本', async ({ page, context }) => {
  await page.goto('/demo')
  await page.getByRole('button', { name: '智慧排程', exact: true }).click()
  const second = await context.newPage()
  await second.bringToFront()
  await second.goto('/demo')
  const reset = second.getByRole('button', { name: '重設虛構示範', exact: true })
  await expect(reset).not.toBeVisible()
  await second.getByText('示範說明', { exact: true }).click()
  await expect(reset).toBeVisible()
  await reset.click()
  await expect(
    second.getByRole('heading', { name: '重設這份虛構示範？', exact: true }),
  ).toBeVisible()
  await second.getByRole('button', { name: '確認重設示範', exact: true }).click()
  await expect(second.getByText('虛構示範已重設。', { exact: true })).toBeVisible()
  await page.bringToFront()
  await page.getByRole('button', { name: '套用示範草稿', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('另一個分頁已更新示範')
  await second.bringToFront()
  await second.reload()
  await expect(
    second.getByRole('list', { name: '示範當日時間軸' }).getByRole('listitem'),
  ).toHaveCount(5)
})

test('底圖故障保留位置清單，離線仍可在本機排程及記帳', async ({ page, context }) => {
  await page.route('https://tiles.openfreemap.org/**', (route) => route.abort())
  await page.goto('/demo')
  const collapsedMap = page.getByRole('button', { name: '查看行程地圖', exact: true })
  await expect(page.getByRole('region', { name: '當日行程地圖' })).toBeVisible()
  if (await collapsedMap.isVisible()) await collapsedMap.click()
  await expect(page.getByRole('button', { name: '收合行程地圖', exact: true })).toHaveAttribute(
    'aria-expanded',
    'true',
  )
  await expect(page.getByRole('list', { name: '當日位置清單' })).toBeVisible()
  await context.setOffline(true)
  try {
    await expect(
      page.getByText('目前離線：本機編排與分帳仍可使用，底圖需連線。', { exact: true }),
    ).toBeVisible()
    await page.getByRole('button', { name: '智慧排程', exact: true }).click()
    await page.getByRole('button', { name: '套用示範草稿', exact: true }).click()
    await expect(page.getByText('已儲存於此瀏覽器。', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: '旅費分帳', exact: true }).click()
    await page.getByRole('button', { name: '新增虛構支出', exact: true }).click()
    await page.getByLabel('支出名稱', { exact: true }).fill('離線點心（虛構）')
    await page.getByLabel('支出金額', { exact: true }).fill('30')
    await page.getByRole('button', { name: '儲存虛構支出', exact: true }).click()
    await expect(page.getByRole('group', { name: '支出合計', exact: true })).toContainText(
      'TWD 11,100.00',
    )
  } finally {
    await context.setOffline(false)
  }
})
