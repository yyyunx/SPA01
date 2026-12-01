import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { PDFDocument } from 'pdf-lib'
import { createVerifiedAccount, loginAs } from './verified-account'

test('預覽確認後才下載實際繁中 PDF，私人資料不加入摘要', async ({ page, request }, info) => {
  await page.goto('/trips')
  await loginAs(page, await createVerifiedAccount(request))
  await page.getByRole('button', { name: '建立旅程', exact: true }).click()
  await page.getByLabel('旅程名稱', { exact: true }).fill('臺南繁體中文匯出驗收')
  await page.getByLabel('目的地', { exact: true }).fill('臺南市')
  await page.getByLabel('開始日期', { exact: true }).fill('2026-12-04')
  await page.getByLabel('結束日期', { exact: true }).fill('2026-12-04')
  await page.getByLabel('旅程說明（選填）').fill('private@example.test 不可匯出')
  await page.getByRole('button', { name: '儲存旅程', exact: true }).click()
  await page.getByRole('button', { name: '編輯當日行程', exact: true }).click()
  await page.getByText('新增固定活動', { exact: true }).click()
  await page.getByLabel('固定活動名稱').fill('臺灣繁體中文午餐')
  await page.getByRole('button', { name: '加入固定活動', exact: true }).click()
  await page.getByRole('button', { name: '儲存共用行程', exact: true }).click()
  await page.getByRole('button', { name: '分享行程', exact: true }).click()
  await page.getByRole('button', { name: '預覽分享內容', exact: true }).click()
  const pdfButton = page.getByRole('button', { name: '下載 PDF', exact: true })
  await expect(pdfButton).toBeDisabled()
  await expect(page.getByRole('textbox', { name: '分享內容預覽', exact: true })).not.toHaveValue(
    /private@example/u,
  )
  await page
    .getByRole('checkbox', { name: '我已核對預覽，了解副本可以被轉傳', exact: true })
    .check()
  const downloaded = page.waitForEvent('download')
  await pdfButton.click()
  const download = await downloaded
  const path = info.outputPath('行程.pdf')
  await download.saveAs(path)
  const pdf = await PDFDocument.load(await readFile(path))
  expect(pdf.getTitle()).toBe('臺南繁體中文匯出驗收')
  expect(pdf.getPageCount()).toBeGreaterThan(0)
  const calendarDownload = page.waitForEvent('download')
  await page.getByRole('button', { name: '下載 ICS', exact: true }).click()
  const calendar = await calendarDownload
  const calendarPath = info.outputPath('行程.ics')
  await calendar.saveAs(calendarPath)
  const value = (await readFile(calendarPath, 'utf8')).replace(/\r\n[ \t]/gu, '')
  expect(value).toContain('DTSTART:20261204T010000Z')
  expect(value).toContain('SUMMARY:臺灣繁體中文午餐')
  expect(value).not.toContain('private@example.test')
  expect(value).not.toContain(new URL(page.url()).pathname.split('/').at(-1)!)
  const nextDownload = page.waitForEvent('download')
  await page.getByRole('button', { name: '下載 ICS', exact: true }).click()
  const next = await nextDownload
  const nextPath = info.outputPath('再次匯出.ics')
  await next.saveAs(nextPath)
  expect((await readFile(nextPath, 'utf8')).replace(/\r\n[ \t]/gu, '').match(/UID:([^\r]+)/u)?.[1]).toBe(value.match(/UID:([^\r]+)/u)?.[1])
})
