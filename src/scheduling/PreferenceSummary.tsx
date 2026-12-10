import { HeartHandshake } from 'lucide-react'
import { useId } from 'react'
import type { PreferenceMetrics } from './schedule-preferences'

const percent = new Intl.NumberFormat('zh-TW', { style: 'percent', maximumFractionDigits: 1 })

export function formatPreferenceRate(value: number | null) {
  return value === null ? '無偏好資料' : percent.format(value)
}

export function PreferenceSummary({
  metrics,
  local = false,
}: {
  metrics: PreferenceMetrics
  local?: boolean
}) {
  const heading = useId()
  return (
    <section className="preference-summary" aria-labelledby={heading}>
      <h4 id={heading}>
        <HeartHandshake size={19} aria-hidden="true" /> 團體公平性
      </h4>
      <dl className="preference-rates">
        <div>
          <dt>團體最低偏好滿足率</dt>
          <dd>{formatPreferenceRate(metrics.minimum)}</dd>
        </div>
        <div>
          <dt>團體平均偏好滿足率</dt>
          <dd>{formatPreferenceRate(metrics.average)}</dd>
        </div>
        <div>
          <dt>我的偏好滿足率</dt>
          <dd>{formatPreferenceRate(metrics.own)}</dd>
        </div>
      </dl>
      {metrics.totalVotes > 0 ? (
        <p>
          已涵蓋 {metrics.coveredVotes}／{metrics.totalVotes}{' '}
          {local ? '筆本機偏好。' : '張有效票。'}
        </p>
      ) : (
        <p>本次候選沒有有效票。</p>
      )}
      <details>
        <summary>偏好滿足率與資料存取</summary>
        <p>
          總票數較高的景點可能無法照顧每位旅伴。排程同時考量最低滿足率、景點價值、移動與等待。沒有有效票時，只比較景點與時間。
        </p>
        <p>
          偏好滿足率以旅伴在本次候選中投過票的景點數為分母，當中排入行程的景點數為分子。零票旅伴略過團體最低與平均的計算。評估實際旅遊滿意度需另外蒐集回饋。
        </p>
        {local ? (
          <p>此為本機偏好紀錄，不受 Firebase 成員角色或資料庫規則保護。</p>
        ) : (
          <p>
            旅程擁有者及編輯者可讀取逐票資料，檢視者可查看共用票數。旅伴人數少時，團體摘要可能反映個人比率。
          </p>
        )}
      </details>
    </section>
  )
}
