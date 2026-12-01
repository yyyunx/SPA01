const maximumLineUrlLength = 8000

export function lineShareUrl(text: string): string {
  if (!text.trim()) throw new Error('沒有可分享的內容。')
  const url = `https://line.me/R/share?text=${encodeURIComponent(text)}`
  if (url.length > maximumLineUrlLength) throw new Error('內容較長，請減少日期或複製完整摘要。')
  return url
}
