import { expect, test } from '@playwright/test'
import { createVerifiedAccount, loginAs } from './verified-account'

test('真實雙人還款：待確認不入帳、部分及全額結清、反向更正與歷史保留', async ({
  page,
  browser,
  request,
}, testInfo) => {
  test.setTimeout(120000)
  const owner = await createVerifiedAccount(request),
    payer = await createVerifiedAccount(request)
  await page.goto('/trips')
  await loginAs(page, owner)
  await page.getByRole('button', { name: '建立旅程', exact: true }).click()
  await page.getByLabel('旅程名稱', { exact: true }).fill('還款結清驗收')
  await page.getByLabel('目的地', { exact: true }).fill('台南')
  await page.getByLabel('開始日期', { exact: true }).fill('2026-12-04')
  await page.getByLabel('結束日期', { exact: true }).fill('2026-12-04')
  await page.getByRole('button', { name: '儲存旅程', exact: true }).click()
  await page.getByRole('button', { name: '邀請旅伴', exact: true }).click()
  await page.getByRole('button', { name: '產生一次性連結', exact: true }).click()
  const address = await page.getByLabel('邀請連結').inputValue()
  await page.getByRole('button', { name: '關閉邀請', exact: true }).click()
  const context = await browser.newContext({ viewport: page.viewportSize() ?? undefined })
  try {
    const peer = await context.newPage()
    await peer.goto(address)
    await loginAs(peer, payer)
    await peer.getByRole('button', { name: '確認加入旅程', exact: true }).click()
    await expect(peer.getByRole('heading', { name: '還款結清驗收' })).toBeVisible()
    await page.getByRole('button', { name: '旅費分帳', exact: true }).click()
    await page.getByRole('button', { name: '儲存財務設定', exact: true }).click()
    await expect(page.getByText('財務設定已儲存。', { exact: true })).toBeVisible()
    await peer.getByRole('button', { name: '旅費分帳', exact: true }).click()
    await page.getByRole('button', { name: '新增支出', exact: true }).click()
    await page.getByLabel('支出名稱', { exact: true }).fill('晚餐')
    await page.getByLabel('支出金額', { exact: true }).fill('100.00')
    await page.getByRole('checkbox', { name: '旅程擁有者', exact: true }).check()
    await page.getByRole('checkbox', { name: '旅伴', exact: true }).check()
    await page.getByRole('button', { name: '儲存支出', exact: true }).click()
    const panel = (screen: typeof page) =>
      screen.getByRole('region', { name: '還款與結清', exact: true })
    const state = (screen: typeof page) =>
      panel(screen).getByRole('group', { name: '我的結清狀態' })
    await expect(state(peer)).toContainText('尚應付 TWD 50.00')
    async function register(amount: string) {
      await panel(peer).getByRole('button', { name: '登記還款', exact: true }).click()
      await peer.getByLabel('還款金額', { exact: true }).fill(amount)
      await peer.getByRole('checkbox', { name: '我已核對實際款項及異動內容' }).check()
      await peer.getByRole('button', { name: '儲存還款異動', exact: true }).click()
      await expect(peer.getByText('還款異動已儲存。', { exact: true })).toBeVisible()
    }
    async function confirm() {
      await panel(page).getByRole('button', { name: '確認收到款項', exact: true }).click()
      await page.getByRole('checkbox', { name: '我已核對實際款項及異動內容' }).check()
      await page.getByRole('button', { name: '儲存還款異動', exact: true }).click()
      await expect(page.getByText('還款異動已儲存。', { exact: true })).toBeVisible()
    }
    await register('20.00')
    await expect(state(peer)).toContainText('尚應付 TWD 50.00')
    await expect(
      panel(peer).getByRole('button', { name: '確認收到款項', exact: true }),
    ).toHaveCount(0)
    await confirm()
    await expect(state(peer)).toContainText('尚應付 TWD 30.00')
    await register('30.00')
    await confirm()
    await expect(state(peer)).toContainText('目前結清')
    await expect(state(page)).toContainText('目前結清')
    const payment = panel(peer).getByRole('listitem').filter({ hasText: 'TWD 30.00' })
    await payment.getByRole('button', { name: '要求反向更正', exact: true }).click()
    await peer.getByLabel('異動原因', { exact: true }).fill('付款登記有誤，雙方同意更正')
    await peer.getByRole('checkbox', { name: '我已核對實際款項及異動內容' }).check()
    await peer.getByRole('button', { name: '儲存還款異動', exact: true }).click()
    await expect(peer.getByText('還款異動已儲存。', { exact: true })).toBeVisible()
    await confirm()
    await expect(state(peer)).toContainText('尚應付 TWD 30.00')
    const reversed = panel(page).getByRole('listitem').filter({ hasText: '已確認 · 反向更正' })
    await reversed.getByRole('button', { name: '查看還款歷史', exact: true }).click()
    await expect(reversed).toContainText('第 2 版 · 確認收到款項')
    await expect(page.getByRole('region', { name: '我的個人預算', exact: true })).toHaveCount(1)
    await expect(panel(page)).toHaveCount(1)
    await page.screenshot({
      path: '.scratch/t28-' + testInfo.project.name + '.png',
      fullPage: true,
    })
    await peer.reload()
    await peer.getByRole('button', { name: '旅費分帳', exact: true }).click()
    await expect(state(peer)).toContainText('尚應付 TWD 30.00')
    await expect(peer.getByRole('group', { name: '支出合計', exact: true })).toContainText(
      'TWD 100.00',
    )
    await peer.getByRole('button', { name: '分享這筆建議', exact: true }).click()
    const share = peer.getByRole('region', { name: '分享單筆建議', exact: true })
    const copy = share.getByRole('button', { name: '複製單筆建議', exact: true })
    await expect(copy).toBeDisabled()
    await expect(share.getByLabel('單筆建議預覽')).toHaveValue(
      'TripSync 建議轉帳（非付款證明）\n旅伴 → 旅程擁有者\nTWD 30.00',
    )
    await share.getByRole('checkbox').check()
    // 只替換作業系統剪貼簿邊界，帳本與帳號沿用真實 Emulator 流程。
    await peer.evaluate(() =>
      Object.defineProperty(navigator.clipboard, 'writeText', {
        configurable: true,
        value: () => Promise.reject(new DOMException('拒絕', 'NotAllowedError')),
      }),
    )
    await copy.click()
    await expect(share.getByText('請選取下方完整文字後複製。', { exact: true })).toBeVisible()
    await share.getByLabel('單筆建議預覽').focus()
    expect(
      await share
        .getByLabel('單筆建議預覽')
        .evaluate((el: HTMLTextAreaElement) =>
          el.value.slice(el.selectionStart, el.selectionEnd),
        ),
    ).toContain('TWD 30.00')
    await share.getByRole('button', { name: '取消分帳分享', exact: true }).click()
    await expect(share).toHaveCount(0)
  } finally {
    await context.close()
  }
})
