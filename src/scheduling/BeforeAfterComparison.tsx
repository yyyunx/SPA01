import { useId } from 'react'
import { baselineLabels, scheduleMetrics } from './baseline-comparison'
import type { BaselinePlan } from './baseline-comparison'
import type { ScheduleCandidate } from './greedy-schedule'
import { scheduleIssueText } from './itinerary-copy'
import { formatMinute } from './ItineraryEditor'
import { evaluateDay } from './manual-day'
import type { DayDraft, DayEvaluation } from './manual-day'

const metricLabels = {
  travel: '移動分鐘',
  wait: '等待分鐘',
  visits: '候選景點',
  activities: '全部活動',
  required: '必去保留',
  votes: '保留票數',
  highVotes: '高票保留（至少 2 票）',
  conflicts: '硬限制衝突',
}
const deltaText = (value: number) => (value > 0 ? `+${value}` : String(value))

export function BaselineComparison({ plans }: { plans: readonly BaselinePlan[] }) {
  return (
    <section className="baseline-comparison" aria-label="四法同輸入比較">
      <h4>四法同輸入比較</h4>
      <p>
        相同候選、有效票、交通與硬限制。人工原序只計本次候選及鎖定項目；括號為相對原序差值，負數表示減少。
      </p>
      <p>
        最近鄰按有向交通分鐘逐站選擇，固定活動分段，優先可行必去，同距依 ID；沒有起點時首站依
        ID。它與插入法皆不保證最佳解。
      </p>
      <div className="baseline-cards">
        {plans.map((plan) => (
          <article key={plan.method} className="schedule-option">
            <h5>{baselineLabels[plan.method]}</h5>
            <dl>
              {Object.entries(metricLabels).map(([key, label]) => {
                const metric = key as keyof typeof metricLabels
                return (
                  <div key={key}>
                    <dt>{label}</dt>
                    <dd>
                      {plan.metrics[metric]}（{deltaText(plan.delta[metric])}）
                    </dd>
                  </div>
                )
              })}
            </dl>
            {!plan.canApply && (
              <p className="notice notice-error">尚未找到符合所有必去景點及硬限制的可行解。</p>
            )}
            <details>
              <summary>順序、時間與限制</summary>
              <ol>
                {plan.evaluation.rows.map((row) => (
                  <li key={row.itemId}>
                    {row.name} · {formatMinute(row.starts)}–{formatMinute(row.ends)}
                    {row.kind === 'fixed' ? ' · 固定活動' : ''}
                  </li>
                ))}
              </ol>
              {plan.evaluation.issues.map((issue, index) => (
                <p key={index}>{scheduleIssueText[issue.code]}</p>
              ))}
              <ul>
                {plan.unplaced.map((item) => (
                  <li key={item.id}>
                    {item.name}：
                    {item.reasons
                      .map((reason) =>
                        reason === 'low-score'
                          ? '插入分數未達門檻。'
                          : reason === 'not-selected'
                            ? '本次搜尋未選入。'
                            : scheduleIssueText[reason],
                      )
                      .join(' ')}
                  </li>
                ))}
              </ul>
            </details>
          </article>
        ))}
      </div>
    </section>
  )
}

function RouteSketch({ before, after }: { before: DayDraft; after: DayDraft }) {
  const title = useId()
  const routes = [before, after].map((draft) =>
    [draft.origin, ...draft.items, draft.destination].filter((point) => point !== null),
  )
  const locations = routes.flatMap((route) => route.flatMap(({ location }) => location ?? []))
  const latitudes = locations.map(({ lat }) => lat)
  const longitudes = locations.map(({ lng }) => lng)
  const west = Math.min(...longitudes),
    east = Math.max(...longitudes)
  const south = Math.min(...latitudes),
    north = Math.max(...latitudes)
  const middleLatitude = (south + north) / 2
  const longitudeScale = Math.cos((middleLatitude * Math.PI) / 180)
  const scale = Math.max(((east - west) * longitudeScale) / 440, (north - south) / 200, 0.000001)
  const x = (lng: number) => 250 + ((lng - (west + east) / 2) * longitudeScale) / scale
  const y = (lat: number) => 120 - (lat - (south + north) / 2) / scale
  return (
    <div className="comparison-route" data-empty={!locations.length}>
      <svg viewBox="0 0 500 240" role="img" aria-labelledby={title}>
        <title id={title}>原序與草稿路線示意</title>
        <rect width="500" height="240" rx="14" fill="#f1f7f4" />
        {routes.map((route, index) => (
          <g
            key={index}
            fill={index ? '#086055' : '#735f8a'}
            stroke={index ? '#086055' : '#735f8a'}
          >
            {route.map((point, position) => {
              const previous = route[position - 1]?.location
              const current = point.location
              return (
                current && (
                  <g key={position}>
                    {previous && (
                      <line
                        x1={x(previous.lng)}
                        y1={y(previous.lat)}
                        x2={x(current.lng)}
                        y2={y(current.lat)}
                        strokeWidth={index ? 3 : 6}
                        strokeDasharray={index ? undefined : '8 5'}
                        opacity="0.7"
                      />
                    )}
                    <circle cx={x(current.lng)} cy={y(current.lat)} r={index ? 6 : 10}>
                      <title>
                        {index ? '草稿' : '原序'} · {position + 1} {point.name}
                      </title>
                    </circle>
                  </g>
                )
              )
            })}
          </g>
        ))}
        {!locations.length && (
          <text x="250" y="120" textAnchor="middle" fill="#486258">
            尚無可繪製座標，請參考時間軸
          </text>
        )}
      </svg>
      <p>
        <span className="route-before">┄ 原序</span> <span className="route-after">━ 草稿</span>
      </p>
      <p>示意線不是道路導航，缺少座標的路段不繪製。</p>
    </div>
  )
}

export function BeforeAfterComparison({
  before,
  after,
  candidates,
  scope = '共用',
}: {
  before: DayDraft
  after: { draft: DayDraft; evaluation: DayEvaluation }
  candidates: readonly ScheduleCandidate[]
  scope?: '共用' | '本機' | '示範'
}) {
  const beforeEvaluation = evaluateDay(before)
  const beforeMetrics = scheduleMetrics(before.items, beforeEvaluation, candidates)
  const original = new Map(
    beforeEvaluation.rows.map((row, index) => [row.itemId, { row, index }]),
  )
  const suggested = new Map(
    after.evaluation.rows.map((row, index) => [row.itemId, { row, index }]),
  )
  const ids = new Set([...original.keys(), ...suggested.keys()])
  const metrics = scheduleMetrics(after.draft.items, after.evaluation, candidates)
  return (
    <section className="before-after-comparison" aria-label="行程前後比較">
      <h4>行程前後比較</h4>
      <p>
        原序為完整已存行程；草稿依最新輸入重新計算。未選候選的移除也會列出。僅預覽，尚未覆寫
        {scope}行程。
      </p>
      <dl className="comparison-deltas">
        {Object.entries(metricLabels).map(([key, label]) => {
          const metric = key as keyof typeof metricLabels
          return (
            <div key={key}>
              <dt>{label}</dt>
              <dd>
                {beforeMetrics[metric]} → {metrics[metric]}（
                {deltaText(metrics[metric] - beforeMetrics[metric])}）
              </dd>
            </div>
          )
        })}
      </dl>
      {[beforeEvaluation, after.evaluation].some((evaluation) =>
        evaluation.issues.some(({ code }) => code === 'travel-missing'),
      ) && (
        <p className="notice notice-error">交通資料不足，移動分鐘尚未完整，不能據此宣稱改善。</p>
      )}
      <RouteSketch before={before} after={after.draft} />
      <ol className="comparison-stops">
        {[...ids].map((id) => {
          const prior = original.get(id),
            next = suggested.get(id)
          const row = next?.row ?? prior!.row
          const changed =
            prior &&
            next &&
            (prior.index !== next.index ||
              prior.row.starts !== next.row.starts ||
              prior.row.ends !== next.row.ends)
          return (
            <li key={id}>
              <strong>{row.name}</strong>
              <span>
                {!prior ? '新增' : !next ? '移除' : changed ? '順序／時間調整' : '保留'}
              </span>
              <p>
                原序：
                {prior
                  ? `第 ${prior.index + 1} 站 · ${formatMinute(prior.row.starts)}–${formatMinute(prior.row.ends)}`
                  : '未安排'}
              </p>
              <p>
                草稿：
                {next
                  ? `第 ${next.index + 1} 站 · ${formatMinute(next.row.starts)}–${formatMinute(next.row.ends)}`
                  : '未安排'}
              </p>
            </li>
          )
        })}
      </ol>
      {!ids.size && <p>原序與草稿都沒有可安排項目，請先加入候選或調整限制。</p>}
    </section>
  )
}
