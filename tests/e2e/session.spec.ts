import { expect, test } from '@playwright/test'

const authOrigin = 'http://127.0.0.1:9099'

test('帳號驗證後可管理私人個人資料，重新整理與登出行為一致', async ({ page, request }) => {
  const email = 'traveler-' + crypto.randomUUID() + '@example.test'
  await page.goto('/profile')
  await expect(page.getByRole('heading', { name: '登入 TripSync' })).toBeVisible()
  await page.getByRole('link', { name: '建立帳號' }).click()
  await expect(page.getByRole('heading', { name: '建立帳號' })).toBeVisible()
  await page.goto('/register/')
  await expect(page.getByRole('heading', { name: '建立帳號' })).toBeVisible()
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('密碼', { exact: true }).fill('Demo-Password-91!')
  await page.getByRole('button', { name: '建立帳號' }).click()
  await expect(page.getByRole('heading', { name: '驗證你的 Email' })).toBeVisible()

  const codes = await request.get(authOrigin + '/emulator/v1/projects/demo-tripsync/oobCodes')
  expect(codes.ok()).toBeTruthy()
  const listing: { oobCodes: Array<{ email: string; oobCode: string }> } = await codes.json()
  const verification = listing.oobCodes.find((item) => item.email === email)
  expect(verification).toBeDefined()
  const verified = await request.post(
    authOrigin + '/identitytoolkit.googleapis.com/v1/accounts:update?key=demo',
    {
      data: { oobCode: verification?.oobCode },
    },
  )
  expect(verified.ok()).toBeTruthy()

  await page.getByRole('button', { name: '我已完成驗證' }).click()
  await expect(page.getByRole('heading', { name: '個人資料' })).toBeVisible()
  const navigation = page.getByRole('navigation', { name: '主要導覽' })
  await expect(navigation.getByRole('link', { name: '我的旅程', exact: true })).toBeVisible()
  await expect(navigation.getByRole('link', { name: '帳號設定', exact: true })).toBeVisible()
  await expect(navigation.getByRole('link', { name: '登入', exact: true })).toHaveCount(0)
  await page.getByLabel('暱稱').fill('示範旅伴甲')
  await page.getByRole('button', { name: '儲存個人資料' }).click()
  await expect(page.getByRole('status')).toHaveText('個人資料已儲存')
  await page.reload()
  await expect(page.getByLabel('暱稱')).toHaveValue('示範旅伴甲')
  await page.getByRole('button', { name: '登出' }).click()
  await expect(page.getByRole('heading', { name: '登入 TripSync' })).toBeVisible()
})

test('可在鍵盤操作登入表單並提交重設密碼', async ({ page, request }) => {
  const email = 'reset-' + crypto.randomUUID() + '@example.test'
  const account = await request.post(
    authOrigin + '/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo',
    {
      data: { email, password: 'Demo-Password-91!', returnSecureToken: true },
    },
  )
  expect(account.ok()).toBeTruthy()

  await page.goto('/login')
  const emailField = page.getByLabel('Email')
  await emailField.focus()
  await page.keyboard.press('Tab')
  await expect(page.getByLabel('密碼', { exact: true })).toBeFocused()
  await page.getByRole('link', { name: '忘記密碼？' }).click()
  await expect(page.getByRole('heading', { name: '重設密碼' })).toBeVisible()
  await page.getByLabel('Email').fill(email)
  await page.getByRole('button', { name: '寄送重設連結' }).click()
  await expect(page.getByRole('status')).toContainText('如果這個 Email 已註冊')

  const codes = await request.get(authOrigin + '/emulator/v1/projects/demo-tripsync/oobCodes')
  const listing: { oobCodes: Array<{ email: string; oobCode: string }> } = await codes.json()
  const reset = listing.oobCodes.find((item) => item.email === email)
  expect(reset).toBeDefined()
  const changed = await request.post(
    authOrigin + '/identitytoolkit.googleapis.com/v1/accounts:resetPassword?key=demo',
    {
      data: { oobCode: reset?.oobCode, newPassword: 'New-Password-92!' },
    },
  )
  expect(changed.ok()).toBeTruthy()
  await page.goto('/login')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('密碼', { exact: true }).fill('Demo-Password-91!')
  await page.getByRole('button', { name: '登入', exact: true }).click()
  await expect(page.getByRole('alert')).toHaveText('Email 或密碼有誤，請檢查後再試。')
  await page.getByLabel('密碼', { exact: true }).fill('New-Password-92!')
  await page.getByRole('button', { name: '登入', exact: true }).click()
  await expect(page.getByRole('heading', { name: '個人資料' })).toBeVisible()
  await expect(page.getByText(email, { exact: true })).toBeVisible()
})

test('從公開首頁進入 Google 登入並建立私人工作階段', async ({ context, page }) => {
  // Firebase 模擬器的本機登入視窗不需要外部樣式或字型。
  await context.route(
    /^https:\/\/(unpkg\.com\/material-components-web@10\/|fonts\.googleapis\.com\/)/,
    (route) => route.abort(),
  )
  await page.goto('/')
  await expect(page.getByRole('heading', { name: /一起規劃/ })).toBeVisible()
  await page
    .getByRole('navigation', { name: '主要導覽' })
    .getByRole('link', { name: '登入', exact: true })
    .click()
  const opened = page.waitForEvent('popup')
  await page.getByRole('button', { name: '使用 Google 繼續' }).click()
  const popup = await opened
  await expect(popup).toHaveURL(/127\.0\.0\.1:9099/)
  await popup.waitForLoadState('domcontentloaded')
  await popup.getByRole('button', { name: 'Add new account' }).click()
  await popup.locator('#email-input').fill('google-' + crypto.randomUUID() + '@example.test')
  await popup.locator('#display-name-input').fill('Google 測試旅伴')
  await popup.getByRole('button', { name: /Sign in with/ }).click()
  await expect(page.getByRole('heading', { name: '個人資料' })).toBeVisible()
  await expect(page.getByLabel('暱稱')).toHaveValue('Google 測試旅伴')
})
