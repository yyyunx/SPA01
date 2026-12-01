import { useEffect, useRef, useState } from 'react'
import { getTripFirestore } from '../lib/firestore'
import { readTransferShare, confirmTransferShare } from './transfer-share-store'
import type { TransferSharePreview } from './transfer-share-store'

export function TransferSharePanel({
  tripId,
  uid,
  from,
  to,
  onClose,
}: {
  tripId: string
  uid: string
  from: string
  to: string
  onClose: () => void
}) {
  const [preview, setPreview] = useState<TransferSharePreview | null>(null),
    [confirmed, setConfirmed] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [manual, setManual] = useState(false),
    [retry, setRetry] = useState(0)
  const alive = useRef(true),
    heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    alive.current = true
    heading.current?.focus()
    return () => {
      alive.current = false
    }
  }, [])
  useEffect(() => {
    let current = true
    void readTransferShare(getTripFirestore(), tripId, uid, from, to)
      .then((v) => {
        if (current) setPreview(v)
      })
      .catch(() => {
        if (current) setError('無法確認最新帳本或當事人權限，請重新預覽。')
      })
    return () => {
      current = false
    }
  }, [tripId, uid, from, to, retry])
  async function send(target: 'copy' | 'native') {
    if (!preview || !confirmed || busy) return
    setBusy(true)
    setError('')
    setNotice('')
    setManual(false)
    try {
      const text = await confirmTransferShare(getTripFirestore(), preview)
      if (!alive.current) return
      if (!navigator.onLine) throw new Error('目前離線，請連線後重新預覽。')
      if (target === 'native') {
        await navigator.share({ text })
        if (alive.current) setNotice('已交給系統分享，請在分享面板選擇 LINE。')
      } else {
        try {
          if (!navigator.clipboard?.writeText) throw new Error()
          await navigator.clipboard.writeText(text)
          if (alive.current) setNotice('已複製單筆建議。')
        } catch {
          if (alive.current) {
            setManual(true)
            setNotice('請選取下方完整文字後複製。')
          }
        }
      }
    } catch (cause) {
      if (alive.current) {
        if (cause instanceof Error && cause.name === 'AbortError') setNotice('已取消系統分享。')
        else {
          setError(
            cause instanceof Error && !('code' in cause)
              ? cause.message
              : '無法重新驗證，請重新預覽；系統分享失敗時可改用複製。',
          )
          setConfirmed(false)
        }
      }
    } finally {
      if (alive.current) setBusy(false)
    }
  }
  return (
    <section className="trip-form-panel" aria-label="分享單筆建議">
      <header className="expense-heading">
        <h3 ref={heading} tabIndex={-1}>
          分享單筆建議
        </h3>
        <button className="text-button" type="button" onClick={onClose}>
          取消分帳分享
        </button>
      </header>
      <p>
        只包含這筆建議的方向、暱稱、幣別及金額。這是建議，不代表已付款；副本可被轉傳，更新後不會同步。
      </p>
      {error && (
        <p role="alert" className="notice notice-error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="notice">
          {notice}
        </p>
      )}
      {!preview && !error && <p role="status">正在核對最新帳本…</p>}
      {preview && (
        <>
          <label>
            單筆建議預覽
            <textarea
              aria-label="單筆建議預覽"
              readOnly
              rows={4}
              value={preview.text}
              onFocus={(e) => {
                if (manual) e.target.select()
              }}
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={confirmed}
              disabled={busy}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            我已核對單筆建議，了解副本可以被轉傳
          </label>
          <div className="form-actions">
            {typeof navigator.share === 'function' && (
              <button
                className="button button-primary"
                type="button"
                disabled={!confirmed || busy}
                onClick={() => void send('native')}
              >
                系統分享（選擇 LINE）
              </button>
            )}
            <button
              className="button button-outlined"
              type="button"
              disabled={!confirmed || busy}
              onClick={() => void send('copy')}
            >
              複製單筆建議
            </button>
          </div>
          <p>若裝置未提供 LINE 分享，請複製後貼至 LINE。</p>
        </>
      )}
      <button
        className="text-button"
        type="button"
        disabled={busy}
        onClick={() => {
          setPreview(null)
          setConfirmed(false)
          setError('')
          setNotice('')
          setRetry((n) => n + 1)
        }}
      >
        重新預覽分帳
      </button>
    </section>
  )
}
