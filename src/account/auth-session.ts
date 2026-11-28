import { useEffect, useState } from 'react'
import { onAuthStateChanged } from 'firebase/auth'
import type { Auth, User } from 'firebase/auth'

type Session =
  { status: 'loading' } | { status: 'error' } | { status: 'ready'; user: User | null }

export function useSession(auth: Auth) {
  const [session, setSession] = useState<Session>({ status: 'loading' })
  useEffect(
    () =>
      onAuthStateChanged(
        auth,
        (user) => setSession({ status: 'ready', user }),
        () => setSession({ status: 'error' }),
      ),
    [auth],
  )
  return { session, syncSession: () => setSession({ status: 'ready', user: auth.currentUser }) }
}
