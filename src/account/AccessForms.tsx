import { useState } from 'react'
import type { FormEvent } from 'react'
import {
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
} from 'firebase/auth'
import type { Auth } from 'firebase/auth'
import { ArrowRight } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { AccountFrame, Feedback } from './AccountFrame'
import { accessPath } from './account-routes'
import { authErrorMessage, isMissingAccount } from './auth-errors'

type FeedbackValue = { kind: 'success' | 'error'; text: string }
const resetSent = '如果這個 Email 已註冊，稍後會收到重設密碼連結。'

export function AccessForm({
  auth,
  next,
  mode,
}: {
  auth: Auth
  next: string
  mode: 'login' | 'register' | 'forgot-password'
}) {
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [status, setStatus] = useState<FeedbackValue | null>(null)
  const [busy, setBusy] = useState<'email' | null>(null)
  const reset = mode === 'forgot-password'
  const register = mode === 'register'

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const address = email.trim()
    setStatus(null)
    setBusy('email')
    try {
      if (reset) {
        await sendPasswordResetEmail(auth, address)
        setStatus({ kind: 'success', text: resetSent })
        return
      }
      if (register) {
        await createUserWithEmailAndPassword(auth, address, password)
      } else {
        await signInWithEmailAndPassword(auth, address, password)
      }
      navigate(next, { replace: true })
    } catch (error) {
      setStatus(
        reset && isMissingAccount(error)
          ? { kind: 'success', text: resetSent }
          : { kind: 'error', text: authErrorMessage(error) },
      )
    } finally {
      setBusy(null)
    }
  }

  const title = reset ? '重設密碼' : register ? '建立帳號' : '登入 TripSync'
  const description = reset
    ? '輸入註冊時使用的 Email，讓我們寄送重設連結。'
    : register
      ? '建立帳號，開始和旅伴共同規劃。'
      : '歡迎回來，接著規劃下一段旅程。'
  const submitLabel = reset ? '寄送重設連結' : register ? '建立帳號' : '登入'

  return (
    <AccountFrame title={title} description={description}>
      <form
        className="form-stack"
        aria-busy={busy !== null}
        onSubmit={(event) => void submit(event)}
      >
        <label className="form-field">
          Email
          <input
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
            autoComplete="email"
            placeholder="you@example.com"
          />
        </label>
        {!reset && (
          <div>
            <label className="form-field">
              密碼
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
                minLength={register ? 6 : undefined}
                aria-describedby={register ? 'password-hint' : undefined}
                autoComplete={register ? 'new-password' : 'current-password'}
              />
            </label>
            {register && (
              <small id="password-hint" className="field-hint">
                至少 6 個字元，請使用此帳號專用的密碼。
              </small>
            )}
          </div>
        )}
        {!reset && !register && (
          <Link className="align-end" to={accessPath('forgot-password', next)}>
            忘記密碼？
          </Link>
        )}
        <Feedback status={status} />
        <button
          className="button button-primary full-width"
          type="submit"
          disabled={busy !== null}
        >
          {busy === 'email' ? '處理中…' : submitLabel}
          <ArrowRight size={17} aria-hidden="true" />
        </button>
      </form>
      {!reset && !register && (
        <details className="account-help">
          <summary>原 Google 帳號如何登入？</summary>
          <p>
            請點「忘記密碼？」寄送重設連結，以原信箱設定密碼；保留原帳號及旅程。請勿另外註冊新帳號。
          </p>
        </details>
      )}
      <p className="account-switch">
        {reset ? (
          <Link to={accessPath('login', next)}>返回登入</Link>
        ) : register ? (
          <>
            已有帳號？ <Link to={accessPath('login', next)}>登入</Link>
          </>
        ) : (
          <>
            第一次使用？ <Link to={accessPath('register', next)}>建立帳號</Link>
          </>
        )}
      </p>
    </AccountFrame>
  )
}
