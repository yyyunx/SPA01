import { expect, test } from '@playwright/test'
import { createVerifiedAccount, loginAs } from './verified-account'
import type { APIRequestContext, Page } from '@playwright/test'
import { writeFile } from 'node:fs/promises'

async function createSavedTrip(page: Page, request: APIRequestContext) {
  await page.route('https://tiles.openfreemap.org/**', (route) => route.abort())
  await page.goto('/trips')
  const account = await createVerifiedAccount(request)
  await loginAs(page, account)
  await page.getByRole('button', { name: '建立旅程', exact: true }).click()
  await page.getByLabel('旅程名稱', { exact: true }).fill('分享驗收旅程（虛構測試）')
  await page.getByLabel('目的地', { exact: true }).fill('台南')
  await page.getByLabel('開始日期', { exact: true }).fill('2026-12-04')
  await page.getByLabel('結束日期', { exact: true }).fill('2026-12-05')
  await page
    .getByLabel('旅程說明（選填）')
    .fill('私人備註 private@example.test private-invite-token')
  await page.getByRole('button', { name: '儲存旅程', exact: true }).click()
  await page.getByRole('button', { name: '編輯當日行程', exact: true }).click()
  await page.getByText('新增固定活動', { exact: true }).click()
  await page.getByLabel('固定活動名稱').fill('已儲存的午餐')
  await page.getByRole('button', { name: '加入固定活動', exact: true }).click()
  await page.getByRole('button', { name: '儲存共用行程', exact: true }).click()
  await expect(page.getByText('已儲存共用行程。')).toBeVisible()
  return account
}

async function previewShare(page: Page) {
  await page.getByRole('button', { name: '分享行程', exact: true }).click()
  const panel = page.getByRole('region', { name: '分享已儲存行程', exact: true })
  await panel.getByRole('button', { name: '預覽分享內容', exact: true }).click()
  await expect(panel.getByRole('textbox', { name: '分享內容預覽', exact: true })).toHaveValue(
    /已儲存的午餐/u,
  )
  return panel
}

test('分享先預覽已存版本，私人備註及未儲存草稿不外流，取消後保留草稿，桌面可實際複製', async ({
  page,
  request,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await createSavedTrip(page, request)
  await page.getByRole('button', { name: '編輯當日行程', exact: true }).click()
  await page.getByText('新增固定活動', { exact: true }).click()
  await page.getByLabel('固定活動名稱').fill('未儲存草稿活動')
  await page.getByLabel('固定開始時間').fill('12:00')
  await page.getByRole('button', { name: '加入固定活動', exact: true }).click()
  await page.getByRole('button', { name: '分享行程', exact: true }).click()
  const panel = page.getByRole('region', { name: '分享已儲存行程', exact: true })
  await expect(panel.getByRole('checkbox', { name: '2026-12-05', exact: false })).toBeDisabled()
  await panel.getByRole('button', { name: '預覽分享內容', exact: true }).click()
  const preview = panel.getByRole('textbox', { name: '分享內容預覽', exact: true })
  await expect(preview).toHaveValue(/已儲存的午餐/u)
  const text = await preview.inputValue()
  expect(text).not.toContain('未儲存草稿活動')
  expect(text).not.toContain('private@example.test')
  expect(text).not.toContain('private-invite-token')
  await expect(panel.getByRole('button', { name: '複製摘要', exact: true })).toBeDisabled()
  await panel
    .getByRole('checkbox', { name: '我已核對預覽，了解副本可以被轉傳', exact: true })
    .check()
  await panel.getByRole('button', { name: '複製摘要', exact: true }).click()
  await expect(panel.getByText('已複製行程摘要。', { exact: true })).toBeVisible()
  // Windows 系統剪貼簿會將 LF 轉為 CRLF；僅統一換行表示，仍逐字核對完整內容。
  expect(
    (await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/gu, '\n'),
  ).toBe(text)
  await panel.getByRole('button', { name: '取消分享', exact: true }).click()
  await expect(page.getByRole('heading', { name: '未儲存草稿活動', exact: true })).toBeVisible()
})

test('旅伴更新已存日程後舊預覽停用，重新確認才交接白名單內容給 LINE 官方入口', async ({
  page,
  request,
  browser,
}, testInfo) => {
  const account = await createSavedTrip(page, request)
  const panel = await previewShare(page)
  const confirmation = panel.getByRole('checkbox', {
    name: '我已核對預覽，了解副本可以被轉傳',
    exact: true,
  })
  await confirmation.check()
  const secondContext = await browser.newContext({ viewport: page.viewportSize() ?? undefined })
  try {
    const second = await secondContext.newPage()
    await second.goto(page.url())
    await loginAs(second, account)
    await second.getByRole('button', { name: '編輯當日行程', exact: true }).click()
    await second.getByLabel('可用時間結束').fill('17:00')
    await second.getByRole('button', { name: '儲存共用行程', exact: true }).click()
    await expect(panel.getByRole('alert')).toContainText('共用行程已有變更')
    await expect(panel.getByRole('button', { name: '確認交給 LINE', exact: true })).toBeDisabled()
    await panel.getByRole('button', { name: '預覽分享內容', exact: true }).click()
    await expect(confirmation).not.toBeChecked()
    await confirmation.check()
    const expected = await panel
      .getByRole('textbox', { name: '分享內容預覽', exact: true })
      .inputValue()
    await page.screenshot({
      path: `.scratch/t24-preview-${testInfo.project.name}.png`,
      fullPage: true,
    })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    )
    let target = ''
    // 僅攔截外部 LINE 邊界；不冒充 LINE App 已收件或已傳送。
    await page.route('https://line.me/R/share?**', async (route) => {
      target = route.request().url()
      await route.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: '<p>LINE 外部邊界測試</p>',
      })
    })
    await panel.getByRole('button', { name: '確認交給 LINE', exact: true }).click()
    await expect(page).toHaveURL(/^https:\/\/line\.me\/R\/share\?/u)
    expect(new URL(target).searchParams.get('text')).toBe(expected)
    expect(target).not.toContain('private-invite-token')
    await writeFile('.scratch/t24-line-test-url.txt', target, 'utf8')
  } finally {
    await secondContext.close()
  }
})

test('剪貼簿遭瀏覽器拒絕時不宣稱已複製，仍可選取完整預覽文字', async ({ page, request }) => {
  await createSavedTrip(page, request)
  const panel = await previewShare(page)
  await panel
    .getByRole('checkbox', { name: '我已核對預覽，了解副本可以被轉傳', exact: true })
    .check()
  const expected = await panel
    .getByRole('textbox', { name: '分享內容預覽', exact: true })
    .inputValue()
  // 剪貼簿是作業系統邊界，拒絕情境不替換行程或資料庫。
  await page.evaluate(() =>
    Object.defineProperty(navigator.clipboard, 'writeText', {
      configurable: true,
      value: () => Promise.reject(new DOMException('拒絕', 'NotAllowedError')),
    }),
  )
  await panel.getByRole('button', { name: '複製摘要', exact: true }).click()
  await expect(panel.getByText('已複製行程摘要。', { exact: true })).toHaveCount(0)
  await expect(
    panel.getByText('瀏覽器無法自動複製，請選取預覽文字後複製。', { exact: true }),
  ).toBeVisible()
  await panel.getByRole('button', { name: '選取預覽文字', exact: true }).click()
  expect(
    await panel
      .getByRole('textbox', { name: '分享內容預覽', exact: true })
      .evaluate((element: HTMLTextAreaElement) =>
        element.value.slice(element.selectionStart, element.selectionEnd),
      ),
  ).toBe(expected)
})

test('檢視者能預覽共用行程，擁有者撤回成員資格後立即清除分享內容與操作', async ({
  page,
  request,
  browser,
}) => {
  await createSavedTrip(page, request)
  await page.getByRole('button', { name: '邀請旅伴', exact: true }).click()
  await page.getByRole('combobox', { name: '邀請角色', exact: true }).selectOption('viewer')
  await page.getByRole('button', { name: '產生一次性連結', exact: true }).click()
  const link = page.getByLabel('邀請連結')
  await expect(link).toBeVisible()
  const address = await link.inputValue()
  await page.getByRole('button', { name: '關閉邀請', exact: true }).click()
  const secondContext = await browser.newContext({ viewport: page.viewportSize() ?? undefined })
  try {
    const second = await secondContext.newPage()
    await second.goto(address)
    await loginAs(second, await createVerifiedAccount(request))
    await second.getByRole('button', { name: '確認加入旅程', exact: true }).click()
    await expect(second.getByLabel('目前角色')).toHaveText('檢視者')
    const panel = await previewShare(second)
    await page.getByRole('button', { name: '管理成員', exact: true }).click()
    await page.getByRole('button', { name: '移除旅伴', exact: true }).click()
    await page.getByRole('button', { name: '確認移除', exact: true }).click()
    await expect(
      second.getByRole('heading', { name: '旅程存取已結束', exact: true }),
    ).toBeVisible()
    await expect(panel).toHaveCount(0)
    await expect(second.getByRole('button', { name: '確認交給 LINE', exact: true })).toHaveCount(
      0,
    )
  } finally {
    await secondContext.close()
  }
})
