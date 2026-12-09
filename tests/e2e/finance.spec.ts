import { expect, test } from '@playwright/test'
import { createAccount, loginAs } from './account-fixture'

test('擁有者可設定預算並新增更正支出，重新整理後保留正式資料', async ({ page, request }) => {
  const account = await createAccount(request)
  await page.goto('/trips')
  await loginAs(page, account)
  await page.getByRole('button', { name: '建立旅程', exact: true }).click()
  await page.getByLabel('旅程名稱', { exact: true }).fill('旅費驗收')
  await page.getByLabel('目的地', { exact: true }).fill('台南')
  await page.getByLabel('開始日期', { exact: true }).fill('2026-12-04')
  await page.getByLabel('結束日期', { exact: true }).fill('2026-12-04')
  await page.getByRole('button', { name: '儲存旅程', exact: true }).click()
  await expect(page.getByRole('heading', { name: '旅費驗收' })).toBeVisible({ timeout: 12000 })
  await page.getByRole('button', { name: '旅費分帳', exact: true }).click({ timeout: 6000 })
  await page.getByLabel('旅程幣別', { exact: true }).selectOption('TWD')
  await page.getByLabel('旅程總預算', { exact: true }).fill('100.00')
  await page.getByRole('button', { name: '儲存財務設定', exact: true }).click()
  await expect(page.getByText('財務設定已儲存。', { exact: true })).toBeVisible()
  await expect(
    page
      .getByRole('region', { name: '旅程預算', exact: true })
      .getByText('TWD 100.00', { exact: true }),
  ).toBeVisible()
  const dashboard = page.getByRole('region', { name: '旅費摘要', exact: true })
  await expect(dashboard.getByText('尚無支出，總預算尚未使用。', { exact: true })).toBeVisible({
    timeout: 6000,
  })
  await page.getByRole('button', { name: '新增支出', exact: true }).click({ timeout: 6000 })
  await page.getByLabel('支出名稱', { exact: true }).fill('在地午餐')
  await page.getByLabel('支出金額', { exact: true }).fill('1.00')
  await page.getByRole('button', { name: '儲存支出', exact: true }).click()
  const receipt = page
    .getByRole('list', { name: '支出紀錄' })
    .getByRole('listitem')
    .filter({ hasText: '在地午餐' })
  await expect(receipt).toContainText('TWD 1.00')
  await receipt.getByRole('button', { name: '更正支出', exact: true }).click()
  await page.getByLabel('支出金額', { exact: true }).fill('1.50')
  await page.getByRole('button', { name: '儲存支出', exact: true }).click()
  await expect(receipt).toContainText('TWD 1.50')
  await expect(dashboard.getByRole('group', { name: '支出合計', exact: true })).toContainText(
    'TWD 1.50',
  )
  await page.getByRole('button', { name: '編輯財務設定', exact: true }).click()
  await page.getByLabel('旅程總預算', { exact: true }).fill('1.00')
  await page.getByRole('button', { name: '儲存財務設定', exact: true }).click()
  await expect(dashboard.getByRole('group', { name: '超出預算', exact: true })).toContainText(
    'TWD 0.50',
  )
  await page.context().setOffline(true)
  await dashboard.getByRole('button', { name: '重新讀取摘要', exact: true }).click()
  await expect(dashboard.getByRole('alert')).toContainText('無法核對完整帳本')
  await expect(dashboard.getByRole('group', { name: '支出合計', exact: true })).toHaveCount(0)
  await page.context().setOffline(false)
  await dashboard.getByRole('button', { name: '重新讀取摘要', exact: true }).click()
  await expect(dashboard.getByRole('group', { name: '支出合計', exact: true })).toContainText(
    'TWD 1.50',
  )
  await page.reload()
  await page.getByRole('button', { name: '旅費分帳', exact: true }).click()
  await expect(
    page
      .getByRole('region', { name: '旅程預算', exact: true })
      .getByText('TWD 1.00', { exact: true }),
  ).toBeVisible()
  await expect(receipt).toContainText('TWD 1.50')
})

test('兩位旅伴可記帳並處理更正競爭，失權清除帳務且歷史暱稱保留', async ({
  browser,
  page,
  request,
}, testInfo) => {
  test.setTimeout(90000)
  const [owner, editor] = await Promise.all([createAccount(request), createAccount(request)])
  await page.goto('/trips')
  await loginAs(page, owner)
  await page.getByRole('button', { name: '建立旅程', exact: true }).click()
  await page.getByLabel('旅程名稱', { exact: true }).fill('多人旅費驗收')
  await page.getByLabel('目的地', { exact: true }).fill('台南')
  await page.getByLabel('開始日期', { exact: true }).fill('2026-12-04')
  await page.getByLabel('結束日期', { exact: true }).fill('2026-12-04')
  await page.getByRole('button', { name: '儲存旅程', exact: true }).click()
  await expect(page.getByRole('heading', { name: '多人旅費驗收' })).toBeVisible()
  await page.getByRole('button', { name: '邀請旅伴', exact: true }).click()
  await page.getByRole('button', { name: '產生一次性連結', exact: true }).click()
  const address = await page.getByLabel('邀請連結').inputValue()
  await page.getByRole('button', { name: '關閉邀請', exact: true }).click()
  const otherBrowser = await browser.newContext({ viewport: page.viewportSize() ?? undefined })
  try {
    const peer = await otherBrowser.newPage()
    await peer.goto(address)
    await loginAs(peer, editor)
    await peer.getByRole('button', { name: '確認加入旅程', exact: true }).click()
    await expect(peer.getByRole('heading', { name: '多人旅費驗收' })).toBeVisible()
    await page.getByRole('button', { name: '旅費分帳', exact: true }).click()
    await page.getByLabel('旅程總預算', { exact: true }).fill('100.00')
    await page.getByRole('button', { name: '儲存財務設定', exact: true }).click()
    await expect(page.getByText('財務設定已儲存。', { exact: true })).toBeVisible()
    await peer.getByRole('button', { name: '旅費分帳', exact: true }).click()
    await page.getByRole('button', { name: '新增支出', exact: true }).click()
    await page.getByLabel('支出名稱', { exact: true }).fill('純代墊午餐')
    await page.getByLabel('支出金額', { exact: true }).fill('1.00')
    await page.getByRole('checkbox', { name: /^旅程擁有者 · [0-9A-Z]{13}$/u }).uncheck()
    await page.getByRole('checkbox', { name: /^旅伴 · [0-9A-Z]{13}$/u }).check()
    await expect(page.getByText('付款人僅代墊，未參與分攤。', { exact: true })).toBeVisible()
    await page.screenshot({
      path: '.scratch/t13-' + testInfo.project.name + '-preview.png',
      fullPage: true,
    })
    await page.getByRole('button', { name: '儲存支出', exact: true }).click()
    const receipt = (screen: typeof page, title: string) =>
      screen
        .getByRole('list', { name: '支出紀錄' })
        .getByRole('listitem')
        .filter({ hasText: title })
    await expect(receipt(peer, '純代墊午餐')).toContainText('僅代墊')
    const summary = (screen: typeof page) =>
      screen.getByRole('region', { name: '旅費摘要', exact: true })
    await expect(
      summary(peer).getByRole('list', { name: '建議轉帳', exact: true }),
    ).toContainText(/旅伴 · [0-9A-Z]{13} → 旅程擁有者 · [0-9A-Z]{13}/u)
    await expect(
      summary(peer).getByRole('list', { name: '建議轉帳', exact: true }),
    ).toContainText('TWD 1.00')
    await expect(
      receipt(peer, '純代墊午餐').getByRole('button', { name: '更正支出', exact: true }),
    ).toHaveCount(0)
    await peer.getByRole('button', { name: '新增支出', exact: true }).click()
    await peer.getByLabel('支出名稱', { exact: true }).fill('旅伴車資')
    await peer.getByLabel('支出金額', { exact: true }).fill('2.00')
    await peer.getByLabel('支出分類', { exact: true }).selectOption('transport')
    await peer.getByRole('button', { name: '儲存支出', exact: true }).click()
    await expect(receipt(page, '旅伴車資')).toContainText('TWD 2.00')
    await receipt(peer, '旅伴車資').getByRole('button', { name: '更正支出', exact: true }).click()
    await peer.getByLabel('支出金額', { exact: true }).fill('2.50')
    await receipt(page, '旅伴車資').getByRole('button', { name: '更正支出', exact: true }).click()
    await page.getByLabel('支出金額', { exact: true }).fill('3.00')
    await page.getByRole('button', { name: '儲存支出', exact: true }).click()
    await expect(
      peer.getByText('這筆支出已有新版，目前草稿未儲存。', { exact: true }),
    ).toBeVisible()
    await expect(peer.getByLabel('支出金額', { exact: true })).toHaveValue('2.50')
    await expect(
      summary(peer).getByRole('group', { name: '支出合計', exact: true }),
    ).toContainText('TWD 4.00')
    await expect(peer.getByRole('button', { name: '儲存支出', exact: true })).toBeDisabled()
    await peer.getByRole('button', { name: '載入最新支出', exact: true }).click()
    await expect(peer.getByLabel('支出金額', { exact: true })).toHaveValue('3.00')
    await peer.getByLabel('支出金額', { exact: true }).fill('3.50')
    await peer.getByRole('button', { name: '儲存支出', exact: true }).click()
    await expect(receipt(page, '旅伴車資')).toContainText('TWD 3.50')
    await expect(
      summary(page).getByRole('group', { name: '支出合計', exact: true }),
    ).toContainText('TWD 4.50')
    await expect(
      summary(peer).getByRole('group', { name: '支出合計', exact: true }),
    ).toContainText('TWD 4.50')
    await page.screenshot({
      path: '.scratch/t14-' + testInfo.project.name + '-dashboard.png',
      fullPage: true,
    })
    await expect(
      summary(page)
        .getByRole('list', { name: '分類支出', exact: true })
        .getByRole('listitem')
        .filter({ hasText: '交通' }),
    ).toContainText('TWD 3.50')
    await page.getByRole('button', { name: '管理成員', exact: true }).click()
    await page.getByLabel(/^旅伴 · [0-9A-Z]{13}的角色$/u).selectOption('viewer')
    await expect(peer.getByText('目前無權查看帳務。', { exact: true })).toBeVisible()
    await expect(peer.getByRole('list', { name: '支出紀錄' })).toHaveCount(0)
    await expect(peer.getByRole('region', { name: '旅費摘要', exact: true })).toHaveCount(0)
    await page.getByRole('button', { name: /^移除 旅伴 · [0-9A-Z]{13}$/u }).click()
    await page.getByRole('button', { name: '確認移除', exact: true }).click()
    await expect(peer.getByRole('heading', { name: '旅程存取已結束' })).toBeVisible()
    await page.getByRole('button', { name: '關閉成員管理', exact: true }).click()
    await receipt(page, '純代墊午餐')
      .getByRole('button', { name: '更正支出', exact: true })
      .click()
    await expect(
      page.getByRole('checkbox', { name: /^旅伴 · [0-9A-Z]{13}（已離團）$/u }),
    ).toBeChecked()
    await page.getByLabel('支出金額', { exact: true }).fill('1.25')
    await page.getByRole('button', { name: '儲存支出', exact: true }).click()
    await expect(receipt(page, '純代墊午餐')).toContainText('TWD 1.25')
    await receipt(page, '純代墊午餐').getByText('查看 1 位旅伴的分攤', { exact: true }).click()
    await expect(receipt(page, '純代墊午餐')).toContainText(/旅伴 · [0-9A-Z]{13} · TWD 1\.25/u)
  } finally {
    await otherBrowser.close()
  }
})
