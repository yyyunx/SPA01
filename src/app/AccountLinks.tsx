import { ArrowRight } from 'lucide-react'
import { NavLink } from 'react-router-dom'

export function PublicAccountLinks() {
  return (
    <>
      <NavLink className="header-link" to="/login">
        登入
      </NavLink>
      <NavLink className="button button-header" to="/register">
        註冊 <ArrowRight size={16} aria-hidden="true" />
      </NavLink>
    </>
  )
}
