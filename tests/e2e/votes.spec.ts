import { expect, test } from '@playwright/test'
import { createAccount, loginAs } from './account-fixture'

test('同帳號的兩個瀏覽器都能投票，仍只計一票，撤票同步且必去保留', async ({
  browser,
  page,
  request,
}) => {
  const account = await createAccount(request)
  await page.route('https://tiles.openfreemap.org/**', (route) => route.abort())
  await page.goto('/trips')
  await loginAs(page, account)
  await page.getByRole('button', { name: '建立旅程', exact: true }).click()
  await page.getByLabel('旅程名稱', { exact: true }).fill('投票驗收旅程')
  await page.getByLabel('目的地', { exact: true }).fill('台南')
  await page.getByLabel('開始日期', { exact: true }).fill('2026-12-04')
  await page.getByLabel('結束日期', { exact: true }).fill('2026-12-04')
  await page.getByRole('button', { name: '儲存旅程', exact: true }).click()
  await page.getByRole('button', { name: '景點收藏', exact: true }).click()
  await page.getByRole('button', { name: '新增景點', exact: true }).click()
  await page.getByLabel('搜尋景點名稱、地址或 Google Maps 連結', { exact: true }).fill('團隊想去的美術館')
  await page.getByRole('button', { name: '儲存景點', exact: true }).click()
  const cards = page.getByRole('list', { name: '已收藏景點' })
  await expect(cards.getByRole('heading', { name: '團隊想去的美術館' })).toBeVisible()

  const otherContext = await browser.newContext({ viewport: page.viewportSize() ?? undefined })
  try {
    const second = await otherContext.newPage()
    await second.route('https://tiles.openfreemap.org/**', (route) => route.abort())
    await second.goto(page.url())
    await loginAs(second, account)
    await second.getByRole('button', { name: '景點收藏', exact: true }).click()
    const secondCards = second.getByRole('list', { name: '已收藏景點' })
    await expect(secondCards.getByText('0 票', { exact: true })).toBeVisible()
    const firstVote = cards.getByRole('button', { name: '投一票', exact: true })
    const secondVote = secondCards.getByRole('button', { name: '投一票', exact: true })
    await Promise.all([firstVote.click(), secondVote.click()])
    await expect(cards.getByText('1 票', { exact: true })).toBeVisible()
    await expect(secondCards.getByText('1 票', { exact: true })).toBeVisible()
    await cards.getByRole('button', { name: '標記必去', exact: true }).click()
    await expect(secondCards.getByText('必去', { exact: true })).toBeVisible()
    await secondCards.getByRole('button', { name: '撤回投票', exact: true }).click()
    await expect(cards.getByText('0 票', { exact: true })).toBeVisible()
    await expect(cards.getByText('必去', { exact: true })).toBeVisible()
  } finally {
    await otherContext.close()
  }
})
