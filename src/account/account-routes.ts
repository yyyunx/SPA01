export const accountPages = ['login', 'register', 'forgot-password', 'profile'] as const

export type AccountPage = (typeof accountPages)[number]

export function getReturnPath(search: string, state: unknown) {
  const next = state && typeof state === 'object' && 'returnTo' in state
    ? state.returnTo
    : new URLSearchParams(search).get('next')
  if (
    typeof next !== 'string' ||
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
