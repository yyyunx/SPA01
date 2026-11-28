import { Compass } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { ReactNode } from 'react'

export function AccountFrame({
  title,
  description,
  children,
}: {
  title: string
  description?: string
  children: ReactNode
}) {
  return (
    <main id="main" className="container account-page">
      <aside className="account-image" aria-hidden="true">
        <img src="/taiwan-coast.jpg" alt="" />
        <div>
          <Compass size={21} /> TripSync
        </div>
      </aside>
      <section className="account-panel" aria-labelledby="account-title">
        <div className="account-panel-inner">
          <Link className="context-link" to="/">
            TripSync 首頁
          </Link>
          <h1 id="account-title">{title}</h1>
          {description && <p className="intro">{description}</p>}
          {children}
        </div>
      </section>
    </main>
  )
}

export function Feedback({
  status,
}: {
  status: { kind: 'success' | 'error'; text: string } | null
}) {
  if (!status) return null
  return (
    <p
      className={status.kind === 'error' ? 'notice notice-error' : 'notice notice-success'}
      role={status.kind === 'error' ? 'alert' : 'status'}
    >
      {status.text}
    </p>
  )
}
