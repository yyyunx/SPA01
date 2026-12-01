import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'

export function PublicAccountLinks() {
  return (
    <>
      <Link className="header-link" to="/login">
        登入
      </Link>
      <Link className="button button-header" to="/register">
        註冊 <ArrowRight size={16} aria-hidden="true" />
      </Link>
    </>
  )
}
