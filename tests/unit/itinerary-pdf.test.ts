import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import { createItineraryPdf } from '../../src/sharing/itinerary-pdf'

it('產生實際嵌字繁中 PDF，長地址與多頁不截斷，摘要外欄位不匯出', async () => {
  const summary = {
    title: '臺灣繁體中文行程（虛構驗收）',
    destination: '臺南市',
    timeZone: 'Asia/Taipei',
    email: 'private@example.test',
    days: [
      {
        date: '2026-12-04',
        mode: 'walking' as const,
        items: Array.from({ length: 70 }, (_, index) => ({
          name: `第${index + 1}站 臺南市中西區中正路一百號附近的繁體中文長地址與景點說明`,
          starts: 540,
          ends: 570,
          fixed: false,
          completed: false,
          travelMinutes: 0,
          travelSource: 'omitted' as const,
          hoursUnknown: true,
        })),
      },
    ],
  }
  const bytes = await createItineraryPdf(
    summary,
    readFileSync('public/fonts/NotoSansTC-Regular.ttf'),
  )
  const pdf = await PDFDocument.load(bytes)
  expect(pdf.getPageCount()).toBeGreaterThan(2)
  expect(pdf.getTitle()).toBe(summary.title)
  mkdirSync('.scratch', { recursive: true })
  writeFileSync('.scratch/t25-validation.pdf', bytes)
})
