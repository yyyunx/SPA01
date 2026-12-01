import { PDFDocument, rgb } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import { itinerarySummaryText } from './itinerary-summary'
import type { ItinerarySummary } from './itinerary-summary'
import { downloadFile } from './download-file'

export async function createItineraryPdf(
  summary: ItinerarySummary,
  fontBytes: Uint8Array,
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create()
  pdf.registerFontkit(fontkit)
  // 完整嵌入以保留繁中字形對應，避免子集化後部分閱讀器缺字。
  const font = await pdf.embedFont(fontBytes, { subset: false })
  pdf.setTitle(summary.title)
  pdf.setAuthor('TripSync')
  let page = pdf.addPage([595.28, 841.89]),
    y = 784
  const nextPage = () => {
    page = pdf.addPage([595.28, 841.89])
    y = 784
  }
  for (const line of itinerarySummaryText(summary).split('\n')) {
    if (!line) {
      y -= 10
      continue
    }
    const size = line.startsWith('TripSync') ? 17 : /^\d{4}-/u.test(line) ? 14 : 11
    let part = ''
    const draw = () => {
      if (y < 58) nextPage()
      page.drawText(part, { x: 44, y, size, font, color: rgb(0.07, 0.2, 0.19) })
      y -= size + 8
      part = ''
    }
    for (const char of line) {
      if (part && font.widthOfTextAtSize(part + char, size) > 507) draw()
      part += char
    }
    if (part) draw()
  }
  pdf
    .getPages()
    .forEach((sheet, index) =>
      sheet.drawText(`TripSync | ${index + 1} / ${pdf.getPageCount()}`, {
        x: 44,
        y: 28,
        size: 9,
        font,
      }),
    )
  return pdf.save()
}

export async function downloadItineraryPdf(
  summary: ItinerarySummary,
  active: () => boolean = () => true,
) {
  const response = await fetch(`${import.meta.env.BASE_URL}fonts/NotoSansTC-Regular.ttf`)
  if (!response.ok) throw new Error('無法載入 PDF 繁中字型，請稍後重試。')
  const bytes = await createItineraryPdf(summary, new Uint8Array(await response.arrayBuffer()))
  if (!active()) return false
  downloadFile(
    new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }),
    'TripSync-itinerary.pdf',
  )
  return true
}
