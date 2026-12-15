import { expect, test } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
import { createAccount, loginAs } from './account-fixture'

test('智慧草稿獨立預覽，旅伴改票後拒絕套用，重新產生才發布', async ({
  browser,
  page,
  request,
}, info) => {
  test.setTimeout(65000)
  const account = await createAccount(request)
  await page.route('https://tiles.openfreemap.org/**', (route) => route.abort())
  await page.goto('/trips')
  await loginAs(page, account)
  await page.getByRole('button', { name: '建立旅程', exact: true }).click()
  await page.getByLabel('旅程名稱', { exact: true }).fill('智慧草稿驗收')
  await page.getByLabel('目的地', { exact: true }).fill('台南')
  await page.getByLabel('開始日期', { exact: true }).fill('2026-12-04')
  await page.getByLabel('結束日期', { exact: true }).fill('2026-12-04')
  await page.getByRole('button', { name: '儲存旅程', exact: true }).click()
  await expect(page.getByRole('heading', { name: '智慧草稿驗收' })).toBeVisible({
    timeout: 15000,
  })
  await page.getByRole('button', { name: '景點收藏', exact: true }).click()
  await page.getByRole('button', { name: '新增景點', exact: true }).click()
  await page.getByLabel('搜尋景點名稱、地址或 Google Maps 連結', { exact: true }).fill('文學展館')
  await page.getByRole('button', { name: '儲存景點', exact: true }).click()
  await expect(page.getByRole('list', { name: '已收藏景點' }).getByText('文學展館')).toBeVisible()
  await page.getByRole('button', { name: '每日行程', exact: true }).click()
  await page.getByRole('button', { name: '智慧排程', exact: true }).click({ timeout: 8000 })
  await page.getByRole('button', { name: '產生智慧草稿', exact: true }).click()
  const proposal = page.getByRole('region', { name: '智慧排程草稿' })
  await proposal.getByText('四法比較與方法說明', { exact: true }).click()
  const baseline = proposal.getByRole('region', { name: '四法同輸入比較' })
  await expect(
    baseline.getByRole('heading', { name: 'Nearest Neighbor', exact: true }),
  ).toBeVisible()
  await expect(baseline.getByText('人工原序', { exact: true })).toBeVisible()
  const changes = proposal.getByRole('region', { name: '行程前後比較' })
  await expect(changes.getByRole('img', { name: '原序與草稿路線示意' })).toBeVisible()
  await expect(changes.getByText('新增', { exact: true })).toBeVisible()
  await expect(changes.getByText('示意線不是道路導航，缺少座標的路段不繪製。')).toBeVisible()
  await expect(
    baseline.getByRole('heading', { name: 'Greedy Insertion + Local Search', exact: true }),
  ).toBeVisible()
  await expect(proposal.getByText('未找到更好的鄰近安排。', { exact: false })).toBeVisible()
  const fairness = proposal.getByRole('region', { name: '團體公平性' })
  await expect(fairness.getByText('無偏好資料', { exact: true })).toHaveCount(3)
  await expect(fairness.getByText('我的偏好滿足率', { exact: true })).toHaveCount(1)
  await fairness.getByText('偏好滿足率與資料存取', { exact: true }).click()
  await expect(fairness.getByText(/擁有者及編輯者可讀取逐票資料/u)).toBeVisible()
  const fairnessChoice = proposal.getByRole('checkbox', { name: /納入團體公平性/u })
  await fairnessChoice.uncheck()
  await proposal.getByRole('button', { name: '產生智慧草稿', exact: true }).click()
  await expect(fairness).toHaveCount(0)
  await fairnessChoice.check()
  await proposal.getByRole('button', { name: '產生智慧草稿', exact: true }).click()
  await expect(fairness.getByText('無偏好資料', { exact: true })).toHaveCount(3)
  await expect(
    proposal.getByRole('list', { name: '智慧草稿時間軸' }).getByText('文學展館', { exact: true }),
  ).toBeVisible()
  await expect(
    proposal.getByRole('list', { name: '智慧草稿時間軸' }).getByText('營業時間待確認。'),
  ).toBeVisible()
  await expect(page.getByText('這天還沒有行程項目。')).toBeVisible()
  await mkdir('.scratch', { recursive: true })
  await proposal.getByText('四法比較與方法說明', { exact: true }).click()
  await proposal.screenshot({ path: `.scratch/t15-${info.project.name}-comparison.png` })

  const context = await browser.newContext({ viewport: page.viewportSize() ?? undefined })
  try {
    const peer = await context.newPage()
    await peer.route('https://tiles.openfreemap.org/**', (route) => route.abort())
    await peer.goto(page.url())
    await loginAs(peer, account)
    await expect(peer.getByText('這天還沒有行程項目。')).toBeVisible()
    await peer.getByRole('button', { name: '景點收藏', exact: true }).click()
    await peer.getByRole('button', { name: '投一票', exact: true }).click()
    await expect(peer.getByRole('button', { name: '撤回投票', exact: true })).toBeVisible()
    await peer.getByRole('button', { name: '每日行程', exact: true }).click()

    const apply = proposal.getByRole('button', { name: '套用到共用行程', exact: true })
    await apply.click()
    await expect(proposal.getByText('排程輸入有新版', { exact: false })).toBeVisible()
    await expect(peer.getByText('這天還沒有行程項目。')).toBeVisible()
    await proposal.getByRole('button', { name: '重新讀取排程輸入', exact: true }).click()
    await proposal.getByRole('button', { name: '產生智慧草稿', exact: true }).click()
    await expect(fairness.getByText('100%', { exact: true })).toHaveCount(3)
    await apply.click()
    const timeline = peer.getByRole('list', { name: '當日時間軸' })
    await expect(timeline.getByRole('heading', { name: '文學展館' })).toBeVisible()
    await page.getByRole('button', { name: '智慧排程', exact: true }).click()
    await proposal.getByRole('checkbox', { name: /文學展館/u }).uncheck()
    await proposal.getByRole('button', { name: '產生智慧草稿', exact: true }).click()
    await expect(changes.getByText('移除', { exact: true })).toBeVisible()
    await expect(changes.getByText('文學展館', { exact: true })).toBeVisible()
    await expect(changes.getByText('保留票數', { exact: true }).locator('..')).toContainText(
      '1 → 0（-1）',
    )
    await expect(changes.getByText('候選景點', { exact: true }).locator('..')).toContainText(
      '1 → 0（-1）',
    )
    await expect(timeline.getByRole('heading', { name: '文學展館' })).toBeVisible()
  } finally {
    await context.close()
  }
})
