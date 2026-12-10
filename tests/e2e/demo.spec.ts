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
  await page.getByRole('link', { name: '一鍵體驗完整台南旅程', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: '台南三天兩夜好友之旅', exact: true }),
  ).toBeVisible()
  await expect(
    page.getByText(
      '五位旅伴、投票、訂位、住宿、消費與還款均為虛構；40 個景點名稱與座標有官方來源。停留、分類與金額為示範設定，營業時間及價格待確認。資料只保存在此瀏覽器，不會建立私人旅程或真實多人同步。',
      { exact: true },
    ),
  ).toBeVisible()
  await page.getByRole('button', { name: '景點收藏', exact: true }).click()
  const castle = page
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { name: '安平古堡', exact: true }) })
  const castleSearch = new URL('https://www.google.com/maps/search/?api=1')
  castleSearch.searchParams.set('query', '安平古堡,台南')
  await expect(castle.getByRole('link', { name: '在 Google Maps 搜尋' }))
    .toHaveAttribute('href', castleSearch.href)
  await expect(castle.getByRole('link', { name: '座標定位（備援）' })).toBeVisible()
  await expect(castle.getByText('2 票', { exact: true })).toBeVisible()
  await castle.getByRole('button', { name: '撤回投票', exact: true }).click()
  await expect(castle.getByText('1 票', { exact: true })).toBeVisible()
  await expect(page.getByLabel('搜尋示範景點', { exact: true })).toBeVisible()
  await page.getByLabel('搜尋示範景點', { exact: true }).fill('四草')
  await expect(
    page.getByRole('button', { name: '已收藏 四草綠色隧道', exact: true }),
  ).toBeDisabled()
  await page
    .getByRole('list', { name: '已收藏示範景點' })
    .getByRole('button', { name: '移出收藏', exact: true })
    .click()
  await page.getByRole('button', { name: '收藏 四草綠色隧道', exact: true }).click()
  await expect(
    page
      .getByRole('list', { name: '已收藏示範景點' })
      .getByRole('heading', { name: '四草綠色隧道', exact: true }),
  ).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: '景點收藏', exact: true }).click()
  await expect(castle.getByText('1 票', { exact: true })).toBeVisible()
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
  await page.getByRole('button', { name: '12月5日', exact: true }).click()
  await page.getByRole('button', { name: '行程救援', exact: true }).click()
  await expect(page.getByRole('combobox', { name: '發生事件' }).getByRole('option')).toHaveCount(
    6,
  )
  await page.getByRole('combobox', { name: '發生事件' }).selectOption('rain')
  await page
    .getByRole('group', { name: '受影響景點', exact: true })
    .getByRole('checkbox', { name: '漁光島', exact: true })
    .check()
  await page.getByRole('button', { name: '預覽救援草稿', exact: true }).click()
  await page.getByRole('button', { name: '確認套用救援', exact: true }).click()
  await expect(page.getByRole('list', { name: '示範當日時間軸' })).toContainText('安平餐廳午餐')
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

test('虛構三日旅程可預覽公平方案再套用，第二天手動管理後保留', async ({ page }) => {
  await page.route('https://tiles.openfreemap.org/**', (route) => route.abort())
  await page.goto('/demo')
  await page.getByRole('button', { name: '智慧排程', exact: true }).click()
  const comparison = page.getByRole('region', { name: '方案比較' })
  await expect(comparison.getByRole('radio').first()).toBeChecked()
  await expect(page.getByRole('region', { name: '團體公平性' })).toBeVisible()
  const before = page.getByRole('list', { name: '示範當日時間軸' })
  await expect(before.getByRole('heading', { name: '午餐集合（虛構訂位）' })).toBeVisible()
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
    .selectOption({ label: '原林百貨' })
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
    'TWD 21,100.00',
  )
  await expect(dashboard.getByRole('group', { name: '預算剩餘', exact: true })).toContainText(
    'TWD 3,900.00',
  )
  await page.getByRole('button', { name: '新增虛構支出', exact: true }).click()
  await page.getByLabel('支出名稱', { exact: true }).fill('咖啡（虛構）')
  await page.getByLabel('支出金額', { exact: true }).fill('300.01')
  await expect(dashboard.getByRole('group', { name: '支出合計', exact: true })).toContainText(
    'TWD 21,100.00',
  )
  await page.getByRole('button', { name: '儲存虛構支出', exact: true }).click()
  await expect(dashboard.getByRole('group', { name: '支出合計', exact: true })).toContainText(
    'TWD 21,400.01',
  )
  await page.reload()
  await page.getByRole('button', { name: '旅費分帳', exact: true }).click()
  await expect(dashboard.getByRole('group', { name: '支出合計', exact: true })).toContainText(
    'TWD 21,400.01',
  )
  await expect(dashboard.getByRole('region', { name: '旅伴帳務表' })).toContainText(
    'TWD 4,480.02',
  )
})

test('示範重設須確認，舊分頁的排程不能覆寫重設後的新樣本', async ({ page, context }) => {
  await page.goto('/demo')
  await page.getByRole('button', { name: '智慧排程', exact: true }).click()
  const second = await context.newPage()
  await second.goto('/demo')
  const reset = second.getByRole('button', { name: '重設虛構示範', exact: true })
  await expect(reset).toBeVisible()
  await reset.click()
  await expect(
    second.getByRole('heading', { name: '重設這份虛構示範？', exact: true }),
  ).toBeVisible()
  await second.getByRole('button', { name: '確認重設示範', exact: true }).click()
  await expect(second.getByText('虛構示範已重設。', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '套用示範草稿', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('另一個分頁已更新示範')
  await second.reload()
  await expect(
    second.getByRole('list', { name: '示範當日時間軸' }).getByRole('listitem'),
  ).toHaveCount(5)
})

test('底圖故障保留位置清單，離線仍可在本機排程及記帳', async ({ page, context }) => {
  await page.route('https://tiles.openfreemap.org/**', (route) => route.abort())
  await page.goto('/demo')
  await page.getByRole('button', { name: '查看行程地圖', exact: true }).click()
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
      'TWD 21,130.00',
    )
  } finally {
    await context.setOffline(false)
  }
})
