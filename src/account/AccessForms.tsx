import { useState } from 'react'
import type { FormEvent } from 'react'
import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
} from 'firebase/auth'
import type { Auth, User } from 'firebase/auth'
import { ArrowRight, MailCheck } from 'lucide-react'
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
  const [busy, setBusy] = useState<'email' | 'google' | null>(null)
  const reset = mode === 'forgot-password'
  const register = mode === 'register'

  function continueAfterLogin(user: User) {
    navigate(user.emailVerified ? next : accessPath('verify-email', next), { replace: true })
  }

  async function signInWithGoogle() {
    setStatus(null)
    setBusy('google')
    try {
      const result = await signInWithPopup(auth, new GoogleAuthProvider())
      continueAfterLogin(result.user)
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
        const result = await createUserWithEmailAndPassword(auth, address, password)
        let message: FeedbackValue | undefined
        try {
          await sendEmailVerification(result.user)
        } catch (error) {
          message = { kind: 'error', text: authErrorMessage(error) }
        }
        navigate(accessPath('verify-email', next), { replace: true, state: message })
        return
      }
      const result = await signInWithEmailAndPassword(auth, address, password)
      continueAfterLogin(result.user)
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
      : '登入後即可回到自己的旅程。'
  const submitLabel = reset ? '寄送重設連結' : register ? '建立帳號' : '登入'

  return (
    <AccountFrame title={title} description={description}>
      {!reset && (
        <>
          <button
            className="button button-outlined full-width"
            type="button"
            onClick={() => void signInWithGoogle()}
            disabled={busy !== null}
          >
            <span className="google-mark" aria-hidden="true">
              G
            </span>
            {busy === 'google' ? '正在開啟 Google…' : '使用 Google 繼續'}
          </button>
          <div className="form-divider">
            <span>或使用 Email</span>
          </div>
        </>
      )}
      <form className="form-stack" onSubmit={(event) => void submit(event)}>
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
          <label className="form-field">
            密碼
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
              minLength={register ? 6 : undefined}
              autoComplete={register ? 'new-password' : 'current-password'}
            />
          </label>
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

export function VerifyEmail({
  auth,
  user,
  next,
  onVerified,
  initialFeedback,
}: {
  auth: Auth
  user: User
  next: string
  onVerified: () => void
  initialFeedback: FeedbackValue | null
}) {
  const navigate = useNavigate()
  const [status, setStatus] = useState<FeedbackValue | null>(initialFeedback)
  const [busy, setBusy] = useState<string | null>(null)

  async function run(action: 'check' | 'send' | 'logout') {
    setBusy(action)
    setStatus(null)
    try {
      if (action === 'send') {
        await sendEmailVerification(user)
        setStatus({ kind: 'success', text: '驗證信已寄出，請檢查你的信箱。' })
      } else if (action === 'logout') {
        await signOut(auth)
        navigate(accessPath('login', next), { replace: true })
      } else {
        await user.reload()
        if (!user.emailVerified) {
          setStatus({ kind: 'error', text: '信箱尚未驗證。請先打開信中的連結。' })
          return
        }
        await user.getIdToken(true)
        onVerified()
        navigate(next, { replace: true })
      }
    } catch (error) {
      setStatus({ kind: 'error', text: authErrorMessage(error) })
    } finally {
      setBusy(null)
    }
  }

  return (
    <AccountFrame title="驗證你的 Email" description="打開信箱中的驗證連結，完成後回到這裡繼續。">
      <div className="account-detail">
        <MailCheck size={20} aria-hidden="true" /> <span>{user.email}</span>
      </div>
      <Feedback status={status} />
      <div className="form-stack">
        <button
          className="button button-primary full-width"
          type="button"
          disabled={busy !== null}
          onClick={() => void run('check')}
        >
          {busy === 'check' ? '正在確認…' : '我已完成驗證'}
        </button>
        <button
          className="button button-outlined full-width"
          type="button"
          disabled={busy !== null}
          onClick={() => void run('send')}
        >
          {busy === 'send' ? '正在寄送…' : '重寄驗證信'}
        </button>
        <button
          className="text-button"
          type="button"
          disabled={busy !== null}
          onClick={() => void run('logout')}
        >
          登出
        </button>
      </div>
    </AccountFrame>
  )
}
