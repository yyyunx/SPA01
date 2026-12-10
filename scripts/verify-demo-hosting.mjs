import { chromium, devices, expect } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
const origin = 'http://127.0.0.1:5000'
await mkdir('.scratch/t16-hosting', { recursive: true })
const root = await fetch(origin + '/')
const nested = await fetch(origin + '/demo')
if (!root.ok || !nested.ok || (await root.text()) !== (await nested.text()))
  throw new Error('Hosting SPA rewrite 未通過。')
const browser = await chromium.launch({ headless: true })
const reports = []
async function capture(page, name) {
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot({ path: `.scratch/t16-hosting/${name}.png`, fullPage: true })
}
try {
  for (const [name, options] of [
    ['desktop', { viewport: { width: 1365, height: 900 } }],
    ['mobile', devices['Pixel 7']],
  ]) {
    const context = await browser.newContext(options)
    const requests = [],
      errors = []
    context.on('request', (request) => {
      if (/firestore\.googleapis|identitytoolkit|securetoken/.test(request.url()))
        requests.push(new URL(request.url()).origin)
    })
    const page = await context.newPage()
    page.on('pageerror', (error) => errors.push(error.message))
    await page.route('https://tiles.openfreemap.org/**', (route) => route.abort())
    await page.goto(origin)
    await expect(page.getByRole('heading', { name: '一起規劃， 一起出發。' })).toBeVisible()
    await capture(page, `${name}-home`)
    await page.getByRole('link', { name: '一鍵體驗完整高雄旅程', exact: true }).click()
    await expect(
      page.getByRole('heading', { name: '高雄港都三天兩夜好友之旅', exact: true }),
    ).toBeVisible()
    await expect(page.getByRole('list', { name: '示範當日時間軸' })).toBeVisible()
    await capture(page, `${name}-demo`)
    await page.getByRole('button', { name: '智慧排程', exact: true }).click()
    await expect(
      page.getByRole('region', { name: '方案比較' }).getByRole('radio').first(),
    ).toBeChecked()
    await page
      .getByRole('region', { name: '方案比較' })
      .screenshot({ path: `.scratch/t16-hosting/${name}-comparison.png` })
    await page.getByRole('button', { name: '套用示範草稿', exact: true }).click()
    await expect(page.getByText('已儲存於此瀏覽器。', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: '旅費分帳', exact: true }).click()
    await expect(page.getByRole('group', { name: '支出合計', exact: true })).toContainText(
      'TWD 11,070.00',
    )
    await capture(page, `${name}-finance`)
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    )
    expect(overflow).toBe(false)
    expect(requests).toEqual([])
    expect(errors).toEqual([])
    reports.push({
      name,
      viewport: page.viewportSize(),
      userAgent: await page.evaluate(() => navigator.userAgent),
      firebaseRequests: requests.length,
      pageErrors: errors.length,
      horizontalOverflow: overflow,
    })
    await context.close()
  }
} finally {
  await browser.close()
}
const result = {
  measuredAt: new Date().toISOString(),
  environment:
    '本機 Firebase Hosting Emulator，dist Production Build；未正式部署。手機為 Pixel 7 模擬。',
  rewritePassed: true,
  reports,
}
await writeFile('.scratch/t16-hosting/result.json', JSON.stringify(result, null, 2))
console.log(JSON.stringify(result))
