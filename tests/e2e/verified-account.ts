import { expect } from '@playwright/test'
import type { APIRequestContext, Page } from '@playwright/test'

const authOrigin = 'http://127.0.0.1:9099'
const identity = authOrigin + '/identitytoolkit.googleapis.com/v1/accounts:'
const password = 'TripSync-Workspace-29!'

export async function createVerifiedAccount(request: APIRequestContext) {
  const email = 'traveler-' + crypto.randomUUID() + '@example.test'
  const signup = await request.post(identity + 'signUp?key=demo', {
    data: { email, password, returnSecureToken: true },
  })
  expect(signup.ok()).toBeTruthy()
  const { idToken } = await signup.json()
  const emailSent = await request.post(identity + 'sendOobCode?key=demo', {
    data: { idToken, requestType: 'VERIFY_EMAIL' },
  })
  expect(emailSent.ok()).toBeTruthy()
  const codes = await request.get(authOrigin + '/emulator/v1/projects/demo-tripsync/oobCodes')
  expect(codes.ok()).toBeTruthy()
  const listing: { oobCodes: Array<{ email: string; oobCode: string }> } = await codes.json()
  const verification = listing.oobCodes.find((item) => item.email === email)
  expect(verification).toBeDefined()
  const verified = await request.post(identity + 'update?key=demo', {
    data: { oobCode: verification?.oobCode },
  })
  expect(verified.ok()).toBeTruthy()
  return { email, password }
}

export async function loginAs(
  page: Page,
  account: Awaited<ReturnType<typeof createVerifiedAccount>>,
) {
  await expect(page.getByRole('heading', { name: '登入 TripSync' })).toBeVisible()
  await page.getByLabel('Email').fill(account.email)
  await page.getByLabel('密碼', { exact: true }).fill(account.password)
  await page.getByRole('button', { name: '登入', exact: true }).click()
}
