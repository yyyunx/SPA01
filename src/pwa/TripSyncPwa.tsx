import { useEffect, useState } from 'react'
import { Download, WifiOff } from 'lucide-react'
import { hasUnsavedChanges } from '../lib/use-warn-unsaved-changes'

interface InstallPrompt extends Event {
  prompt: () => Promise<unknown>
}

function isSafariOnIOS() {
  const agent = navigator.userAgent
  return (/iPhone|iPad|iPod/u.test(agent) || (/Macintosh/u.test(agent) && navigator.maxTouchPoints > 1)) &&
    /Version\/[\d.]+.*Safari\//u.test(agent)
}

export function PwaInstall({ online }: { online: boolean }) {
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null)
  const [installError, setInstallError] = useState(false)
  const [installed, setInstalled] = useState(() => window.matchMedia('(display-mode: standalone)').matches ||
    ('standalone' in navigator && navigator.standalone === true))

  useEffect(() => {
    function capture(event: Event) {
      if (!('prompt' in event) || typeof event.prompt !== 'function') return
      event.preventDefault()
      setPrompt(event as InstallPrompt)
      setInstallError(false)
    }
    function markInstalled() {
      setInstalled(true)
      setPrompt(null)
      setInstallError(false)
    }
    window.addEventListener('beforeinstallprompt', capture)
    window.addEventListener('appinstalled', markInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', capture)
      window.removeEventListener('appinstalled', markInstalled)
    }
  }, [])

  if (installed || !online) return null
  if (installError) return <p role="status">安裝視窗未開啟。可從瀏覽器選單安裝 TripSync。</p>
  if (prompt) {
    return <button className="text-button" type="button" onClick={() => {
      setPrompt(null)
      void prompt.prompt().catch(() => setInstallError(true))
    }}><Download size={17} aria-hidden="true" /> 安裝 TripSync</button>
  }
  if (!isSafariOnIOS()) return null
  return (
    <details className="pwa-install-help">
      <summary>如何加入主畫面</summary>
      <p>在 Safari 點「分享」，選「加入主畫面」，再點「加入」。</p>
    </details>
  )
}

function useWaitingUpdate() {
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null)
  const [activated, setActivated] = useState(false)
  useEffect(() => {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
    const workers = navigator.serviceWorker
    let cancelled = false
    let registration: ServiceWorkerRegistration | undefined
    let installing: ServiceWorker | null = null
    let hadWaitingUpdate = false

    function refreshStatus() {
      if (!registration?.waiting || !workers.controller) return
      hadWaitingUpdate = true
      setWaiting(registration.waiting)
    }
    function updateActivated() {
      if (!hadWaitingUpdate) return
      setWaiting(null)
      setActivated(true)
    }
    function watchInstallation() {
      installing?.removeEventListener('statechange', refreshStatus)
      installing = registration?.installing ?? null
      installing?.addEventListener('statechange', refreshStatus)
      refreshStatus()
    }
    function checkForUpdate() {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        void registration?.update().catch(() => undefined)
      }
    }
    function register() {
      void workers.register('/sw.js', { scope: '/', updateViaCache: 'none' }).then(result => {
        if (cancelled) return
        registration = result
        registration.addEventListener('updatefound', watchInstallation)
        workers.addEventListener('controllerchange', updateActivated)
        window.addEventListener('online', checkForUpdate)
        document.addEventListener('visibilitychange', checkForUpdate)
        watchInstallation()
      }).catch(() => undefined)
    }
    if (document.readyState === 'complete') register()
    else window.addEventListener('load', register, { once: true })

    return () => {
      cancelled = true
      window.removeEventListener('load', register)
      registration?.removeEventListener('updatefound', watchInstallation)
      installing?.removeEventListener('statechange', refreshStatus)
      workers.removeEventListener('controllerchange', updateActivated)
      window.removeEventListener('online', checkForUpdate)
      document.removeEventListener('visibilitychange', checkForUpdate)
    }
  }, [])
  return { waiting, activated }
}

export function PwaStatus({ online, demo }: { online: boolean; demo: boolean }) {
  const { waiting, activated } = useWaitingUpdate()
  const [notice, setNotice] = useState('')
  const [preparing, setPreparing] = useState(false)
  const [reloadBlocked, setReloadBlocked] = useState(false)

  function prepareUpdate() {
    if (!waiting || preparing) return
    setPreparing(true)
    setNotice('正在準備更新…')
    const channel = new MessageChannel()
    const timer = window.setTimeout(() => finish('error'), 5000)

    function finish(result: unknown) {
      window.clearTimeout(timer)
      channel.port1.close()
      setPreparing(false)
      if (result === 'other-windows') {
        setNotice('還有其他 TripSync 分頁或視窗。請先完成其中的操作，再關閉其他分頁重試。')
      } else if (result !== 'activating') {
        setNotice('暫時無法更新。請稍後再試或先繼續使用。')
      }
    }

    channel.port1.onmessage = event => finish(event.data)
    try {
      waiting.postMessage({ type: 'TRIPSYNC_PREPARE_UPDATE' }, [channel.port2])
    } catch {
      finish('error')
    }
  }

  function reloadAfterUpdate() {
    if (hasUnsavedChanges()) {
      setReloadBlocked(true)
      return
    }
    window.location.reload()
  }

  if (online && !waiting && !activated) return null
  return (
    <div className="container pwa-status">
      {!online && (
        <p role="status">
          <WifiOff size={17} aria-hidden="true" />
          {demo ? (
            <span><span>目前離線：本機編排與分帳仍可使用，底圖需連線。</span> Google Maps 也需連線。</span>
          ) : (
            <span>目前離線。可使用本機旅程與示範，私人旅程、外部地圖與 Google Maps 需要連線。</span>
          )}
        </p>
      )}
      {waiting && (
        <details>
          <summary><span role="status">TripSync 新版本已準備好</span></summary>
          <p>請先儲存修改。可以在原分頁更新，保留已儲存的本機旅程。</p>
          <button className="text-button" type="button" onClick={prepareUpdate} disabled={preparing || !online}>準備更新</button>
          {notice && <p role="status">{notice}</p>}
        </details>
      )}
      {activated && (
        <div className="pwa-update-ready">
          <p role="status">新版已啟用。儲存修改後，在這個分頁重新整理即可使用。</p>
          <button className="text-button" type="button" onClick={reloadAfterUpdate} disabled={!online}>重新整理此分頁</button>
          {reloadBlocked && <p role="status">這個分頁仍有未儲存的修改。請先儲存或取消編輯。</p>}
        </div>
      )}
    </div>
  )
}
