import { expect, test } from '@playwright/test'
import type { Locator, Page, TestInfo } from '@playwright/test'
import { createAccount, loginAs } from './account-fixture'

async function evidence(target: Locator, info: TestInfo, id: string) {
  if (!process.env.TRIPSYNC_HE_EVIDENCE) return
  await target.screenshot({ path: info.outputPath(id + '.png'), animations: 'disabled' })
}

async function openTrip(page: Page, title: string) {
  await page.getByRole('button', { name: '建立旅程', exact: true }).click()
  await page.getByLabel('旅程名稱', { exact: true }).fill(title)
  await page.getByLabel('目的地', { exact: true }).fill('台南')
  await page.getByLabel('開始日期', { exact: true }).fill('2026-12-12')
  await page.getByLabel('結束日期', { exact: true }).fill('2026-12-13')
  await page.getByLabel('旅程說明（選填）').fill('私人行程說明，邀請摘要不顯示')
  await page.getByRole('button', { name: '儲存旅程', exact: true }).click()
  await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible({
    timeout: 25000,
  })
}

test('HE-01 至 HE-04：分辨同名旅伴、核對邀請與登入狀態', async ({
  page,
  browser,
  request,
}, info) => {
  test.setTimeout(120000)
  const [owner, first, second] = await Promise.all(
    Array.from({ length: 3 }, () => createAccount(request)),
  )
  await page.goto('/trips')
  await loginAs(page, owner)
  const title = '同名旅伴驗收'
  await openTrip(page, title)
  const tripUrl = page.url()
  const contexts = await Promise.all([browser.newContext(), browser.newContext()])
  try {
    const peers = await Promise.all(contexts.map((context) => context.newPage()))
    for (const [index, peer] of peers.entries()) {
      await page.getByRole('button', { name: '邀請旅伴', exact: true }).click()
      const panel = page.getByRole('region', { name: '邀請旅伴', exact: true })
      const role = panel.getByLabel('邀請角色')
      await role.selectOption('viewer')
      await expect(role).toHaveAccessibleDescription(/投票及帳務功能僅供/u)
      await evidence(role.locator('..').locator('..'), info, 'HE-04')
      await role.selectOption('editor')
      await expect(role).toHaveAccessibleDescription(/投票及使用分帳/u)
      await panel.getByRole('button', { name: '產生一次性連結' }).click()
      await peer.goto(await panel.getByLabel('邀請連結').inputValue({ timeout: 15000 }))
      await loginAs(peer, index === 0 ? first : second)
      const summary = peer.getByRole('region', { name: '邀請旅程摘要' })
      await expect(summary).toContainText(title)
      await expect(summary).toContainText('台南 · 2026-12-12 至 2026-12-13')
      await expect(summary).toContainText('邀請者 · 旅程擁有者')
      await expect(peer.getByText('私人行程說明，邀請摘要不顯示')).toHaveCount(0)
      await expect(peer.getByRole('link', { name: '返回我的旅程' })).toBeVisible()
      await evidence(summary.locator('..'), info, 'HE-02')
      await peer.getByRole('button', { name: '確認加入旅程' }).click()
      await expect(peer.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible({
        timeout: 15000,
      })
      await panel.getByRole('button', { name: '關閉邀請' }).click()
    }
    const labels = await Promise.all(
      peers.map(async (peer) =>
        (await peer.getByText(/^你的旅伴身分 · 旅伴 · /u).innerText()).replace(
          '你的旅伴身分 · ',
          '',
        ),
      ),
    )
    expect(new Set(labels).size).toBe(2)
    for (const [index, peer] of peers.entries()) {
      await peer.getByRole('button', { name: '景點收藏', exact: true }).click()
      await expect(
        peer.getByText('你的投票身分 · ' + labels[index], { exact: true }),
      ).toBeVisible()
    }
    await page.getByRole('button', { name: '旅費分帳', exact: true }).click()
    const budget = page.getByLabel('旅程總預算', { exact: true })
    await budget.fill('100')
    await page.getByRole('button', { name: '儲存財務設定' }).click()
    await page.getByRole('button', { name: '新增支出', exact: true }).click()
    const payer = page.getByLabel('付款人', { exact: true })
    for (const label of labels) {
      await expect(payer.getByRole('option', { name: label, exact: true })).toHaveCount(1)
      await expect(page.getByRole('checkbox', { name: label, exact: true })).toBeVisible()
    }
    await payer.selectOption({ label: labels[0] })
    await page.getByRole('checkbox', { name: labels[1], exact: true }).check()
    await page.getByLabel('支出名稱', { exact: true }).fill('旅伴支出驗收')
    await page.getByLabel('支出金額', { exact: true }).fill('10')
    await evidence(payer.locator('xpath=ancestor::form'), info, 'HE-01-expense')
    await page.getByRole('button', { name: '儲存支出' }).click()
    await expect(page.getByText('支出已儲存。', { exact: true })).toBeVisible({ timeout: 15000 })
    await expect(page.getByRole('list', { name: '支出紀錄' })).toContainText(labels[0] + ' 付款')
    await page.getByRole('button', { name: '登記還款', exact: true }).click()
    const recipient = page.getByLabel('收款人', { exact: true })
    await recipient.selectOption({ label: labels[1] })
    await expect(recipient.locator('option:checked')).toHaveText(labels[1])
    await evidence(recipient.locator('xpath=ancestor::form'), info, 'HE-01-repayment')
    await page.getByLabel('還款金額', { exact: true }).fill('1')
    await page.getByRole('checkbox', { name: '我已核對實際款項及異動內容' }).check()
    await page.getByRole('button', { name: '儲存還款異動' }).click()
    await expect(page.getByText('還款異動已儲存。', { exact: true })).toBeVisible()
    for (const peer of peers) {
      await peer.getByRole('button', { name: '旅費分帳', exact: true }).click()
      await expect(peer.getByRole('heading', { name: new RegExp('→ ' + labels[1]) })).toBeVisible()
    }
    await expect(peers[1].getByRole('button', { name: '確認收到款項' })).toBeVisible()
    await expect(peers[0].getByRole('button', { name: '確認收到款項' })).toHaveCount(0)
    await page.getByRole('button', { name: '管理成員' }).click()
    await expect(page.getByLabel(labels[0] + '的角色', { exact: true })).toHaveValue('editor')
    await page.getByLabel(labels[1] + '的角色', { exact: true }).selectOption('viewer')
    await expect(peers[1].getByLabel('目前角色')).toHaveText('檢視者')
    await expect(peers[0].getByLabel('目前角色')).toHaveText('編輯者')
    await expect(
      page.getByRole('button', { name: '移除 ' + labels[1], exact: true }),
    ).toBeVisible()
    await evidence(page.getByRole('region', { name: '旅程成員' }), info, 'HE-01-members')
    const navigation = page.getByRole('navigation', { name: '主要導覽' })
    await page.getByRole('link', { name: 'TripSync 首頁' }).click()
    await expect(navigation.getByRole('link', { name: '我的旅程' })).toHaveAttribute(
      'href',
      '/trips',
    )
    await expect(navigation.getByRole('link', { name: '登入' })).toHaveCount(0)
    await evidence(page.getByRole('banner'), info, 'HE-03')
    await navigation.getByRole('link', { name: '帳號設定' }).click()
    await page.getByRole('button', { name: '登出', exact: true }).click()
    await page.getByRole('banner').getByRole('link', { name: 'TripSync 首頁' }).click()
    await expect(navigation.getByRole('link', { name: '註冊' })).toBeVisible()
    await expect(navigation.getByRole('link', { name: '我的旅程' })).toHaveCount(0)
    await page.goto(tripUrl)
    await expect(page.getByRole('heading', { name: '登入 TripSync' })).toBeVisible()
  } finally {
    await Promise.all(contexts.map((context) => context.close()))
  }
})

test('HE-05、HE-06：手機方案就近操作，救援分數可理解', async ({ page }, info) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/demo')
  await page.getByRole('button', { name: '智慧排程', exact: true }).click()
  const comparison = page.getByRole('region', { name: '方案比較' })
  const option = comparison.getByRole('radio', { name: '少移動', exact: true })
  await option.check()
  const apply = comparison.getByRole('button', { name: '套用示範草稿', exact: true })
  await expect(comparison.getByRole('status')).toHaveText('已選 少移動 · 尚未儲存')
  const start = await option.boundingBox()
  const end = await apply.boundingBox()
  expect(end!.y - start!.y).toBeGreaterThan(0)
  expect(end!.y - start!.y).toBeLessThan(812)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  await evidence(option.locator('xpath=ancestor::article'), info, 'HE-05')
  await comparison.getByRole('button', { name: '關閉示範草稿' }).click()
  await expect(comparison).toHaveCount(0)
  await page.getByRole('button', { name: '智慧排程', exact: true }).click()
  await comparison.getByRole('radio', { name: '少移動', exact: true }).check()
  await apply.click()
  await expect(page.getByText('已儲存於此瀏覽器。', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '12月5日', exact: true }).click()
  await page.getByRole('button', { name: '行程救援', exact: true }).click()
  await page.getByRole('button', { name: '重新規劃行程', exact: true }).click()
  await page.getByText('試算數據', { exact: true }).click()
  const score = page.getByText(/行程變動分數 [0-9.]+/u)
  await expect(score).toBeVisible()
  const explanation = page.getByText(/分數越低.*同一事件.*無金額單位/u)
  await expect(explanation).toBeVisible()
  await evidence(score.locator('..'), info, 'HE-06')
})
