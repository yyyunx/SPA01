import { expect, test } from '@playwright/test'

test('首頁主入口、產品亮點與不同寬度的閱讀及點按空間', async ({ page }, info) => {
  const widths = info.project.name === '桌面 Chromium' ? [320, 768, 1024, 1440] : [320, 375]
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/')
    const demo = page.getByRole('link', { name: '一鍵體驗完整高雄旅程', exact: true })
    await expect(demo).toBeVisible()
    await expect(demo).toHaveAttribute('href', '/demo')
    await expect(page.getByRole('heading', { name: '每個人的想去，都值得被看見' })).toBeVisible()
    await expect(page.getByRole('heading', { name: '三種方案，選你的旅行步調' })).toBeVisible()
    await expect(page.getByRole('heading', { name: '突然下雨，也能接著走' })).toBeVisible()
    expect((await demo.boundingBox())?.height).toBeGreaterThanOrEqual(44)
    const brand = page.getByRole('banner').getByRole('link', { name: 'TripSync 首頁' })
    expect((await brand.boundingBox())?.height).toBeGreaterThanOrEqual(44)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    )
  }
})

test('候選景點預設收合，鍵盤展開後保留二十候選及必去保護', async ({ page }) => {
  await page.goto('/demo')
  await expect(page.getByRole('heading', { name: '高雄港都三天兩夜好友之旅' })).toBeVisible()
  const toggle = page.getByText('調整排程候選', { exact: false })
  await expect(toggle).toBeVisible()
  const group = page.getByRole('group', { name: '本次排程候選 20／20', exact: true })
  await expect(group).not.toBeVisible()
  await toggle.focus()
  await page.keyboard.press('Enter')
  await expect(group).toBeVisible()
  await expect(group.getByRole('checkbox', { checked: true })).toHaveCount(20)
  await expect(
    group.getByRole('checkbox', { name: '駁二藝術特區 · 必去', exact: true }),
  ).toBeDisabled()
  await group.getByRole('checkbox', { name: '鹽埕第一公有市場', exact: true }).uncheck()
  await expect(page.getByText('調整排程候選', { exact: false })).toContainText('19／20')
})

test('登入表單保留標籤與重設入口，舊帳號說明按需展開', async ({ page }) => {
  await page.goto('/login')
  const nav = page.getByRole('navigation', { name: '主要導覽' })
  await expect(nav.getByRole('link', { name: '登入', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  )
  await expect(page.getByLabel('Email')).toBeVisible()
  await expect(page.getByLabel('密碼', { exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: '忘記密碼？' })).toBeVisible()
  const toggle = page.getByText('原 Google 帳號如何登入？', { exact: true })
  await expect(toggle).toBeVisible()
  await toggle.click()
  await expect(page.getByText(/以原信箱設定密碼；保留原帳號及旅程/)).toBeVisible()
  await nav.getByRole('link', { name: '註冊', exact: false }).click()
  await expect(nav.getByRole('link', { name: '註冊', exact: false })).toHaveAttribute(
    'aria-current',
    'page',
  )
  await page.goBack()
  await expect(nav.getByRole('link', { name: '登入', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  )
  await page.goForward()
  await expect(nav.getByRole('link', { name: '註冊', exact: false })).toHaveAttribute(
    'aria-current',
    'page',
  )
  await page.reload()
  await expect(page.getByLabel('密碼', { exact: true })).toBeVisible()
  await expect(page.getByLabel('密碼', { exact: true })).toHaveAccessibleDescription(
    '至少 6 個字元，請使用此帳號專用的密碼。',
  )
})
