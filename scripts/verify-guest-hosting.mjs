import { chromium, devices, expect } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'

const origin = 'http://127.0.0.1:5000'
const output = '.scratch/t21-hosting'
await mkdir(output, { recursive: true })
const [home, guest] = await Promise.all([fetch(origin), fetch(origin + '/guest')])
if (!home.ok || !guest.ok || (await home.text()) !== (await guest.text()))
  throw new Error('Hosting 自訂旅程 SPA rewrite 未通過。')
const reports = []
const browser = await chromium.launch({ headless: true })
try {
  for (const [name, options] of [
    ['desktop', { viewport: { width: 1365, height: 900 } }],
    ['mobile', devices['Pixel 7']],
  ]) {
    const context = await browser.newContext(options)
    const firebase = [],
      errors = []
    context.on('request', (request) => {
      if (
        /firestore\.googleapis|identitytoolkit|securetoken|127\.0\.0\.1:(8080|9099)/u.test(
          request.url(),
        )
      )
        firebase.push(new URL(request.url()).origin)
    })
    const page = await context.newPage()
    page.on('pageerror', (error) => errors.push(error.message))
    await page.goto(origin)
    await page.getByRole('link', { name: '建立自己的本機旅程', exact: true }).click()
    await page.getByLabel('旅程名稱', { exact: true }).fill('自己的台南週末')
    await page.getByLabel('目的地', { exact: true }).fill('台南')
    await page.getByLabel('開始日期', { exact: true }).fill('2026-12-04')
    await page.getByLabel('結束日期', { exact: true }).fill('2026-12-05')
    await page.getByRole('button', { name: '儲存旅程', exact: true }).click()
    for (const place of ['自己選的展館', '自己選的公園']) {
      await page.getByRole('button', { name: '新增景點', exact: true }).click()
      await page.getByLabel('景點名稱', { exact: true }).fill(place)
      await page.getByLabel('緯度', { exact: true }).fill('23')
      await page.getByLabel('經度', { exact: true }).fill('120')
      await page.getByRole('button', { name: '儲存景點', exact: true }).click()
    }
    await page.getByRole('button', { name: '記下本人偏好', exact: true }).first().click()
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.screenshot({ path: `${output}/${name}-places.png`, fullPage: true })
    await page.getByRole('button', { name: '每日行程', exact: true }).click()
    await page.getByRole('button', { name: '智慧排程', exact: true }).click()
    await expect(page.getByRole('region', { name: '團體公平性' })).toContainText('100%')
    await page
      .getByRole('region', { name: '方案比較' })
      .screenshot({ path: `${output}/${name}-comparison.png` })
    await page.getByRole('button', { name: '套用本機草稿', exact: true }).click()
    await page.getByRole('button', { name: '行程救援', exact: true }).click()
    const rescue = page.getByRole('region', { name: '行程救援', exact: true })
    await rescue.getByLabel('目前時間', { exact: true }).fill('09:10')
    await rescue.getByLabel('目前緯度', { exact: true }).fill('23')
    await rescue.getByLabel('目前經度', { exact: true }).fill('120')
    await rescue.getByLabel('延誤後可用時間', { exact: true }).fill('10:00')
    await rescue.getByRole('button', { name: '預覽救援草稿', exact: true }).click()
    await expect(rescue.getByText(/重排錨點 10:00/u)).toBeVisible()
    await expect(rescue.getByRole('button', { name: '關閉救援預覽', exact: true })).toBeVisible()
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.screenshot({ path: `${output}/${name}-rescue.png`, fullPage: true })
    await rescue.getByRole('button', { name: '確認套用救援', exact: true }).click()
    await expect(page.getByText('已套用本機救援行程。', { exact: true })).toBeVisible()
    await page.reload()
    await page.getByText('本機救援歷史', { exact: true }).click()
    await expect(
      page.getByRole('list', { name: '本機救援歷史紀錄' }).getByRole('heading'),
    ).toHaveCount(1)
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    )
    expect(overflow).toBe(false)
    expect(firebase).toEqual([])
    expect(errors).toEqual([])
    reports.push({
      name,
      viewport: page.viewportSize(),
      firebaseRequests: firebase.length,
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
  environment: '本機 Hosting Emulator，正式 dist；Pixel 7 為模擬裝置，未部署。',
  rewritePassed: true,
  reports,
}
await writeFile(`${output}/result.json`, JSON.stringify(result, null, 2))
console.log(JSON.stringify(result))
