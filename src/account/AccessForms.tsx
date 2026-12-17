import { useState } from 'react'
import type { FormEvent } from 'react'
import {
  browserPopupRedirectResolver,
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
} from 'firebase/auth'
import type { Auth } from 'firebase/auth'
import { ArrowRight } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { AccountFrame, Feedback } from './AccountFrame'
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
  const [busy, setBusy] = useState<'email' | 'google' | null>(null)
  const reset = mode === 'forgot-password'
  const register = mode === 'register'

  async function continueWithGoogle() {
    if (busy) return
    setStatus(null)
    setBusy('google')
    try {
      const provider = new GoogleAuthProvider()
      provider.setCustomParameters({ prompt: 'select_account' })
      await signInWithPopup(auth, provider, browserPopupRedirectResolver)
      navigate(next, { replace: true })
    } catch (error) {
      setStatus({ kind: 'error', text: authErrorMessage(error) })
    } finally {
      setBusy(null)
    }
  }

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
        {!reset && (
          <>
            <button
              className="button google-access full-width"
              type="button"
              disabled={busy !== null}
              onClick={() => void continueWithGoogle()}
            >
              <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true">
                <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                <path fill="#4285F4" d="M46.98 24.55c0-1.58-.15-3.11-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 5.99c4.51-4.18 7.09-10.36 7.09-17.64z" />
                <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.28-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24s.92 7.54 2.56 10.78l7.97-6.19z" />
                <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.82l-7.73-5.99c-2.15 1.45-4.92 2.31-8.16 2.31-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
              </svg>
              {busy === 'google' ? '正在等待 Google 登入…' : '使用 Google 帳號繼續'}
            </button>
            <div className="account-divider">或使用 Email</div>
          </>
        )}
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
          <Link className="align-end" to="/forgot-password" state={{ returnTo: next }}>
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
      <p className="account-switch">
        {reset ? (
          <Link to="/login" state={{ returnTo: next }}>返回登入</Link>
        ) : register ? (
          <>
            已有帳號？ <Link to="/login" state={{ returnTo: next }}>登入</Link>
          </>
        ) : (
          <>
            第一次使用？ <Link to="/register" state={{ returnTo: next }}>建立帳號</Link>
          </>
        )}
      </p>
    </AccountFrame>
  )
}
