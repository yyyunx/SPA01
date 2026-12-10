import { MapPin, Sparkles, Users } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { openDemoTrip, readTainanDemoBackups, resetDemoTrip, saveDemoTrip } from './demo-store'
import { DemoPlaces } from './DemoPlaces'
import type { DemoTrip } from './demo-trip'
import { DemoSchedule } from './DemoSchedule'
import { DemoFinance } from './DemoFinance'
import './demo.css'

export default function DemoWorkspace() {
  const [trip, setTrip] = useState<DemoTrip | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [view, setView] = useState<'itinerary' | 'places' | 'finance'>('itinerary')
  const [member, setMember] = useState('demo-a')
  const [confirmReset, setConfirmReset] = useState(false)
  const [legacy, setLegacy] = useState<Awaited<ReturnType<typeof readTainanDemoBackups>>>([])
  useEffect(() => {
    if (confirmReset) document.getElementById('demo-reset-title')?.focus()
  }, [confirmReset])
  useEffect(() => {
    let current = true
    void readTainanDemoBackups().then(
      (copies) => {
        if (current) setLegacy(copies)
      },
      () => undefined,
    )
    void openDemoTrip().then(
      (value) => {
        if (current) setTrip(value)
      },
      (reason) => {
        if (current)
          setError(
            reason instanceof Error
              ? reason.message
              : '無法開啟本機示範，請確認瀏覽器儲存權限後重試。',
          )
      },
    )
    return () => {
      current = false
    }
  }, [attempt])

  function downloadLegacy() {
    const href = URL.createObjectURL(
      new Blob([JSON.stringify(legacy, null, 2)], {
        type: 'application/json',
      }),
    )
    const link = document.createElement('a')
    link.href = href
    link.download = 'tripsync-tainan-demo-backup.json'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(href), 1000)
  }

  async function commit(value: DemoTrip, expectedRevision = trip?.revision) {
    if (!trip || busy || expectedRevision === undefined) return false
    setBusy(true)
    setError('')
    setNotice('')
    try {
      setTrip(await saveDemoTrip(expectedRevision, value))
      setNotice('已儲存於此瀏覽器。')
      return true
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '示範尚未儲存，請重試。')
      return false
    } finally {
      setBusy(false)
    }
  }
  return (
    <main id="main" className="container demo-page">
      <Link className="context-link" to="/">
        回到首頁
      </Link>
      <header className="demo-hero">
        <div>
          <p className="demo-eyebrow">
            <MapPin size={16} aria-hidden="true" /> 高雄港都 · 三天兩夜
          </p>
          <h1>高雄港都三天兩夜好友之旅</h1>
          <p>先照顧每個人的想去，再讓一天走得剛剛好。</p>
          <span className="demo-badge">虛構示範 · 免登入</span>
        </div>
        <div className="demo-hero-art" aria-hidden="true">
          <Sparkles size={64} />
          <span>
            KAOHSIUNG
            <br />
            WITH FRIENDS
          </span>
        </div>
      </header>
      <p className="notice demo-disclosure">
        五位中山大學生、投票、訂位、住宿、消費與還款均為虛構。40
        個高雄景點有來源；停留時間、分類與金額為示範設定，未確認的營業時間會標示「待確認」。資料只保存在此瀏覽器，不會建立私人旅程或真實多人同步。
      </p>
      {legacy.length > 0 && (
        <div className="notice" role="status">
          <p>舊台南示範仍保存在這個瀏覽器。你目前使用高雄新版，重設只影響高雄示範。</p>
          <button type="button" className="text-button" onClick={downloadLegacy}>
            下載舊台南示範備份
          </button>
        </div>
      )}
      <p className="demo-intro-hint">
        只看總票數可能忽略少數偏好。先比較三種方案，再試第二天下雨救援，最後看看分帳及還款結果；所有指標均即時計算。
      </p>
      <details className="trip-form-panel">
        <summary>真實多人操作</summary>
        <p>
          拖曳與跨日移動、真實還款確認及多人同步需登入私人旅程，沿用成員權限。此本機示範不冒充多人協作，也不會匯入虛構旅伴或投票。
        </p>
        <Link className="button button-outlined" to="/trips">
          登入體驗私人旅程功能
        </Link>
        <p>私人旅程 → 邀請旅伴 → 共同編排行程；旅費分帳 → 登記還款 → 收款人確認。</p>
      </details>
      <button
        className="text-button"
        type="button"
        id="demo-reset-open"
        disabled={busy}
        onClick={() => setConfirmReset(true)}
      >
        重設虛構示範
      </button>
      {confirmReset && (
        <section className="trip-form-panel" aria-labelledby="demo-reset-title">
          <h2 id="demo-reset-title" tabIndex={-1}>
            重設這份虛構示範？
          </h2>
          <p>
            這會以高雄初始樣本取代本機高雄示範的操作及支出。舊台南備份、私人帳號與自訂訪客資料仍保留。
          </p>
          <div className="trip-actions">
            <button
              type="button"
              className="button button-primary"
              disabled={busy}
              onClick={async () => {
                setBusy(true)
                try {
                  setTrip(await resetDemoTrip())
                  setError('')
                  setNotice('虛構示範已重設。')
                  setConfirmReset(false)
                  setView('itinerary')
                  setMember('demo-a')
                } catch (reason) {
                  setError(reason instanceof Error ? reason.message : '無法重設示範。')
                } finally {
                  setBusy(false)
                }
              }}
            >
              確認重設示範
            </button>
            <button
              type="button"
              className="button button-outlined"
              disabled={busy}
              onClick={() => {
                setConfirmReset(false)
                requestAnimationFrame(() => document.getElementById('demo-reset-open')?.focus())
              }}
            >
              取消重設
            </button>
          </div>
        </section>
      )}
      {error && (
        <div>
          <p className="notice notice-error" role="alert">
            {error}
          </p>
          <button
            className="button button-outlined"
            type="button"
            onClick={() => {
              setError('')
              setTrip(null)
              setAttempt((value) => value + 1)
            }}
          >
            重新讀取示範
          </button>
        </div>
      )}
      {notice && (
        <p className="notice notice-success" role="status">
          {notice}
        </p>
      )}
      {busy && (
        <p className="notice" role="status">
          正在儲存本機示範…
        </p>
      )}
      {!trip && !error && <p role="status">正在開啟本機虛構旅程…</p>}
      {trip && (
        <>
          <div className="demo-member-bar">
            <Users size={18} aria-hidden="true" />
            <label className="form-field">
              體驗旅伴偏好
              <select value={member} onChange={(event) => setMember(event.target.value)}>
                {trip.members.map(({ uid, displayName, preference }) => (
                  <option key={uid} value={uid}>
                    {displayName} · {preference}
                  </option>
                ))}
              </select>
            </label>
            <p>切換的是虛構角色，投票不會成為真實旅伴資料。</p>
          </div>
          <nav className="demo-tabs" aria-label="示範工作區">
            {(
              [
                ['itinerary', '每日行程'],
                ['places', '景點收藏'],
                ['finance', '旅費分帳'],
              ] as const
            ).map(([key, label]) => (
              <button
                type="button"
                className="button button-outlined"
                aria-pressed={view === key}
                key={key}
                onClick={() => setView(key)}
              >
                {label}
              </button>
            ))}
          </nav>
          {view === 'itinerary' && (
            <DemoSchedule
              key={trip.instanceId}
              trip={trip}
              member={member}
              busy={busy || confirmReset}
              commit={commit}
            />
          )}
          {view === 'places' && (
            <DemoPlaces trip={trip} member={member} busy={busy || confirmReset} commit={commit} />
          )}
        </>
      )}
      {trip && view === 'finance' && (
        <DemoFinance
          key={trip.instanceId}
          trip={trip}
          member={member}
          busy={busy || confirmReset}
          commit={commit}
        />
      )}
    </main>
  )
}
