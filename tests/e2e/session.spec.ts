import { expect, test } from '@playwright/test'

const authOrigin = 'http://127.0.0.1:9099'

test('既有 Google 帳號以信箱重設設定密碼後保留 UID 及私人資料', async ({ page, request }) => {
  const identity = authOrigin + '/identitytoolkit.googleapis.com/v1/accounts:'
  const email = 'migration-' + crypto.randomUUID() + '@example.test'
  // 僅在 Auth Emulator 建立舊版提供者帳號，不呼叫真實 Google。
  const legacy = await request.post(identity + 'signInWithIdp?key=demo', {
    data: {
      requestUri: 'http://localhost',
      returnSecureToken: true,
      postBody: new URLSearchParams({
        providerId: 'google.com',
        id_token: JSON.stringify({
          sub: crypto.randomUUID(),
          email,
          email_verified: true,
        }),
      }).toString(),
    },
  })
  expect(legacy.ok()).toBeTruthy()
  const { localId, idToken } = await legacy.json()
  const commit = await request.post(
    'http://127.0.0.1:8080/v1/projects/demo-tripsync/databases/(default)/documents:commit',
    {
      headers: { Authorization: 'Bearer ' + idToken },
      data: {
        writes: [
          {
            update: {
              name: 'projects/demo-tripsync/databases/(default)/documents/profiles/' + localId,
              fields: {
                displayName: { stringValue: '原帳號旅伴' },
                photoUrl: { stringValue: '' },
              },
            },
            updateTransforms: ['createdAt', 'updatedAt'].map((fieldPath) => ({
              fieldPath,
              setToServerValue: 'REQUEST_TIME',
            })),
          },
        ],
      },
    },
  )
  expect(commit.ok()).toBeTruthy()
  await page.goto('/forgot-password')
  await page.getByLabel('Email').fill(email)
  await page.getByRole('button', { name: '寄送重設連結' }).click()
  await expect(page.getByRole('status')).toContainText('如果這個 Email 已註冊')
  const listing = await (
    await request.get(authOrigin + '/emulator/v1/projects/demo-tripsync/oobCodes')
  ).json()
  const code = listing.oobCodes.find((item: { email: string }) => item.email === email)?.oobCode
  expect(code).toBeTruthy()
  const reset = await request.post(identity + 'resetPassword?key=demo', {
    data: { oobCode: code, newPassword: 'Migrated-Password-29!' },
  })
  expect(reset.ok()).toBeTruthy()
  const reused = await request.post(identity + 'resetPassword?key=demo', {
    data: { oobCode: code, newPassword: 'Another-Password-30!' },
  })
  expect(reused.ok()).toBeFalsy()
  const signed = await request.post(identity + 'signInWithPassword?key=demo', {
    data: { email, password: 'Migrated-Password-29!', returnSecureToken: true },
  })
  expect(signed.ok()).toBeTruthy()
  expect((await signed.json()).localId).toBe(localId)
  await page.goto('/login')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('密碼', { exact: true }).fill('Migrated-Password-29!')
  await page.getByRole('button', { name: '登入', exact: true }).click()
  await expect(page.getByLabel('暱稱')).toHaveValue('原帳號旅伴')
})

test('註冊免驗證信即可管理私人個人資料，重新整理與登出行為一致', async ({ page }) => {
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
  await expect(page.getByRole('button', { name: '使用 Google 繼續' })).toHaveCount(0)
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
