export const accountPages = [
  'login',
  'register',
  'forgot-password',
  'verify-email',
  'profile',
] as const

export type AccountPage = (typeof accountPages)[number]

export function accessPath(page: AccountPage, next: string) {
  const path = '/' + page
  return next === '/profile' ? path : path + '?' + new URLSearchParams({ next }).toString()
}

export function getReturnPath(search: string) {
  const next = new URLSearchParams(search).get('next')
  if (
    !next ||
    !next.startsWith('/') ||
    next.startsWith('//') ||
    next.includes('\\') ||
    /\p{Cc}/u.test(next)
  ) {
    return '/profile'
  }
  const path = next.split(/[?#]/u)[0].replace(/\/+$/u, '').toLowerCase().slice(1)
  return accountPages.some((page) => page === path) ? '/profile' : next
}
