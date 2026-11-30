import { useEffect, useState } from 'react'
import { getTripFirestore } from '../lib/firestore'
import { readRescueHistory } from './rescue-store'
import { rescueEventNames } from './rescue-plan'
import { formatMinute } from './ItineraryEditor'

export function RescueHistory({ tripId, dismiss }: { tripId: string; dismiss: () => void }) {
  const [entries, setEntries] = useState<Awaited<ReturnType<typeof readRescueHistory>> | null>(
    null,
  )
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    let alive = true
    void readRescueHistory(getTripFirestore(), tripId).then(
      (value) => {
        if (alive) {
          setEntries(value)
          setFailed(false)
        }
      },
      () => {
        if (alive) setFailed(true)
      },
    )
    return () => {
      alive = false
    }
  }, [tripId, retry])
  return (
    <section className="smart-schedule" aria-label="救援歷史">
      <div className="smart-schedule-header">
        <h3>救援歷史</h3>
        <button type="button" className="text-button" onClick={dismiss}>
          關閉救援歷史
        </button>
      </div>
      {failed ? (
        <div className="notice notice-error">
          <p role="alert">無法讀取救援歷史。</p>
          <button
            type="button"
            className="text-button"
            onClick={() => {
              setFailed(false)
              setRetry((n) => n + 1)
            }}
          >
            重新讀取
          </button>
        </div>
      ) : !entries ? (
        <p role="status">正在讀取救援歷史…</p>
      ) : entries.length === 0 ? (
        <p>還沒有已套用的救援紀錄。</p>
      ) : (
        <>
          <p>最近 20 筆已套用紀錄，私人預覽不會列入。</p>
          <ol role="list" aria-label="救援歷史紀錄" className="smart-schedule-list">
            {entries.map((entry) => (
              <li key={entry.id}>
                <h4>
                  {new Date(entry.day * 86400000).toISOString().slice(0, 10)} ·{' '}
                  <span>{rescueEventNames[entry.event.kind]}</span>
                </h4>
                <p>套用者 · {entry.authorName}</p>
                {entry.differences.length === 0 && <p>項目時刻未改變，已更新救援事件與錨點。</p>}
                <ul>
                  {entry.differences.map((change) => (
                    <li key={change.id}>
                      {change.name} ·{' '}
                      {change.before === null ? '新增' : formatMinute(change.before)} →{' '}
                      {change.after === null ? '移除' : formatMinute(change.after)}
                      {change.reason && ' · ' + change.reason}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  )
}
