import { expect } from '@playwright/test'
import type { APIRequestContext, Page } from '@playwright/test'

const authOrigin = 'http://127.0.0.1:9099'
const identity = authOrigin + '/identitytoolkit.googleapis.com/v1/accounts:'
const password = 'TripSync-Workspace-29!'

export async function createAccount(request: APIRequestContext) {
  const email = 'traveler-' + crypto.randomUUID() + '@example.test'
  const signup = await request.post(identity + 'signUp?key=demo', {
    data: { email, password, returnSecureToken: true },
  })
  expect(signup.ok()).toBeTruthy()
  return { email, password }
}

export async function loginAs(page: Page, account: Awaited<ReturnType<typeof createAccount>>) {
  await expect(page.getByRole('heading', { name: '登入 TripSync' })).toBeVisible()
  await page.getByLabel('Email').fill(account.email)
  await page.getByLabel('密碼', { exact: true }).fill(account.password)
  await page.getByRole('button', { name: '登入', exact: true }).click()
}
