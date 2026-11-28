export function isSecureImageUrl(url: string) {
  if (url.length > 1024 || !/^https:\/\/[^/@?#\s]+(?:[/?#][^\s]*)?$/u.test(url)) return false

  try {
    const address = new URL(url)
    return address.protocol === 'https:' && !address.username && !address.password
  } catch {
    return false
  }
}
