import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { signOut } from 'firebase/auth'
import type { Auth, User } from 'firebase/auth'
import { CircleUserRound, LogOut, Save } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { getTripFirestore } from '../lib/firestore'
import { AccountFrame, Feedback } from './AccountFrame'
import { authErrorMessage } from './auth-errors'
import type { ProfileInput } from './profile'
import { validateProfile } from './profile'
import { readProfile, saveProfile } from './profile-store'

export default function ProfilePage({ auth, user }: { auth: Auth; user: User }) {
  const db = getTripFirestore()
  const navigate = useNavigate()
  const [profile, setProfile] = useState<ProfileInput | null>(null)
  const [savedPhoto, setSavedPhoto] = useState('')
  const [brokenPhoto, setBrokenPhoto] = useState('')
  const [loadError, setLoadError] = useState(false)
  const [retry, setRetry] = useState(0)
  const [busy, setBusy] = useState<'save' | 'logout' | null>(null)
  const [errorField, setErrorField] = useState<keyof ProfileInput | null>(null)
  const [status, setStatus] = useState<{ kind: 'error' | 'success'; text: string } | null>(null)
  const { uid, displayName } = user

  useEffect(() => {
    let mounted = true
    void readProfile(db, uid)
      .then((result) => {
        if (mounted) {
          setProfile(result ?? { displayName: displayName ?? '', photoUrl: '' })
          setSavedPhoto(result?.photoUrl ?? '')
        }
      })
      .catch(() => {
        if (mounted) setLoadError(true)
      })
    return () => {
      mounted = false
    }
  }, [db, uid, displayName, retry])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!profile || busy) return
    const validated = validateProfile(profile.displayName, profile.photoUrl)
    if (!validated.ok) {
      setErrorField(validated.field)
      setStatus({ kind: 'error', text: validated.message })
      document.getElementById(validated.field)?.focus()
      return
    }

    setErrorField(null)
    setBusy('save')
    setStatus(null)
    try {
      await saveProfile(db, uid, validated.profile)
      setProfile(validated.profile)
      setSavedPhoto(validated.profile.photoUrl)
      setStatus({ kind: 'success', text: '個人資料已儲存' })
    } catch {
      setStatus({ kind: 'error', text: '無法儲存個人資料，請確認網路後重試。' })
    } finally {
      setBusy(null)
    }
  }

  async function logout() {
    setBusy('logout')
    setStatus(null)
    try {
      await signOut(auth)
      navigate('/login', { replace: true })
    } catch (error) {
      setStatus({ kind: 'error', text: authErrorMessage(error) })
      setBusy(null)
    }
  }

  return (
    <AccountFrame
      title="個人資料"
      description="設定旅伴會看見的暱稱與頭像，登入 Email 僅供你使用。"
    >
      <div className="profile-identity">
        <span className="avatar" aria-hidden="true">
          {savedPhoto && savedPhoto !== brokenPhoto ? (
            <img
              src={savedPhoto}
              alt=""
              referrerPolicy="no-referrer"
              onError={() => setBrokenPhoto(savedPhoto)}
            />
          ) : (
            <CircleUserRound size={28} />
          )}
        </span>
        <div>
          <span className="meta-label">登入 Email</span>
          <span className="private-email">{user.email}</span>
        </div>
      </div>
      {loadError && (
        <>
          <p className="notice notice-error" role="alert">
            無法載入個人資料，請檢查網路。
          </p>
          <button
            className="button button-outlined"
            type="button"
            onClick={() => {
              setLoadError(false)
              setRetry(retry + 1)
            }}
          >
            重新載入
          </button>
        </>
      )}
      {!profile && !loadError && <p role="status">正在讀取個人資料…</p>}
      {profile && (
        <form className="form-stack" noValidate onSubmit={(event) => void submit(event)}>
          <label className="form-field" htmlFor="displayName">
            暱稱
            <input
              id="displayName"
              autoComplete="nickname"
              required
              aria-invalid={errorField === 'displayName'}
              disabled={busy !== null}
              value={profile.displayName}
              onChange={(event) => setProfile({ ...profile, displayName: event.target.value })}
            />
          </label>
          <label className="form-field" htmlFor="photoUrl">
            頭像網址 <span className="meta-label">選填</span>
            <input
              id="photoUrl"
              type="url"
              aria-invalid={errorField === 'photoUrl'}
              disabled={busy !== null}
              value={profile.photoUrl}
              onChange={(event) => setProfile({ ...profile, photoUrl: event.target.value })}
              placeholder="https://…"
            />
          </label>
          <Feedback status={status} />
          <button
            className="button button-primary full-width"
            type="submit"
            disabled={busy !== null}
          >
            <Save size={17} aria-hidden="true" /> {busy === 'save' ? '正在儲存…' : '儲存個人資料'}
          </button>
        </form>
      )}
      {!profile && <Feedback status={status} />}
      <Link className="button button-outlined full-width" to="/trips">
        我的旅程
      </Link>
      <button
        className="text-button logout-button"
        type="button"
        disabled={busy !== null}
        onClick={() => void logout()}
      >
        <LogOut size={17} aria-hidden="true" /> {busy === 'logout' ? '正在登出…' : '登出'}
      </button>
    </AccountFrame>
  )
}
