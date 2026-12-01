import { scheduleIssueText, travelLegLabel } from './itinerary-copy'
import { formatMinute } from './ItineraryEditor'
import { destinationId, originId } from './manual-day'
import type { ScheduleIssue } from './manual-day'
import { PreferenceSummary } from './PreferenceSummary'
import type { SchedulePreview } from './schedule-preview'

const scoreNumber = new Intl.NumberFormat('zh-TW', { maximumFractionDigits: 3 })
export function SmartScheduleSummary({
  proposal,
  local = false,
}: {
  proposal: SchedulePreview
  local?: boolean
}) {
  const { result, preferences } = proposal
  const { rows, totalTravel, totalWait, issues, finish, finalLeg } = result.evaluation
  const inserted = new Map(result.insertions.map((entry) => [entry.id, entry]))
  const missingRequired = result.unplaced.some(({ required }) => required)
  const names = new Map(
    [...result.draft.items, ...result.unplaced].map(({ id, name }) => [id, name]),
  )
  names.set(originId, result.draft.origin?.name ?? '當日起點')
  names.set(destinationId, result.draft.destination?.name ?? '當日終點')

  function issueMessage({ code, from, itemId }: ScheduleIssue) {
    const route = [from, itemId].flatMap((id) => (id && names.get(id)) || [])
    return route.length
      ? route.join(' → ') + ' · ' + scheduleIssueText[code]
      : scheduleIssueText[code]
  }
  return (
    <div className="smart-schedule-preview">
      <h4>草稿預覽</h4>
      {preferences && <PreferenceSummary metrics={preferences} local={local} />}
      <p className="smart-schedule-metrics">
        移動 {totalTravel} 分鐘 · 等待 {totalWait} 分鐘 · {rows.length} 項安排
      </p>
      <p className="smart-schedule-metrics">
        局部搜尋採用 {result.search.rounds} 輪調整。
        {result.search.stopped === 'round-limit' ? '已達 8 輪上限。' : '未找到更好的鄰近安排。'}
      </p>
      {result.search.changes.length > 0 && (
        <details>
          <summary>查看搜尋調整</summary>
          <ol>
            {result.search.changes.map((change, index) => (
              <li key={index}>
                {change.kind === 'swap'
                  ? `交換 ${names.get(change.itemId)} 與 ${names.get(change.otherId)}`
                  : change.kind === 'relocate'
                    ? `調整 ${names.get(change.itemId)} 的位置`
                    : change.kind === 'replace'
                      ? `以 ${names.get(change.itemId)} 替換 ${names.get(change.removedId)}`
                      : change.removedId
                        ? `以必去景點 ${names.get(change.itemId)} 替換 ${names.get(change.removedId)}`
                        : `補入必去景點 ${names.get(change.itemId)}`}
              </li>
            ))}
          </ol>
        </details>
      )}
      {missingRequired && (
        <p className="notice notice-error" role="alert">
          尚未找到符合所有必去景點的可行解。
        </p>
      )}
      {!!rows.length && (
        <ol aria-label="智慧草稿時間軸" role="list" className="smart-schedule-list">
          {rows.map((row) => {
            const choice = inserted.get(row.itemId)
            return (
              <li key={row.itemId}>
                <span className="smart-schedule-time">
                  {formatMinute(row.starts)}–{formatMinute(row.ends)}
                </span>
                <div>
                  <strong>{row.name}</strong>
                  {row.kind === 'fixed' && <small>固定活動</small>}
                  {row.completed && <small>已完成</small>}
                  <p>
                    抵達 {formatMinute(row.arrives)}
                    {row.transit.source !== 'omitted' && ' · ' + travelLegLabel(row.transit)}
                    {row.waitMinutes > 0 && ` · 等待 ${row.waitMinutes} 分鐘`}
                  </p>
                  {choice && (
                    <p>
                      {choice.votes} 張有效票 · 初次插入得分 {scoreNumber.format(choice.score)}
                    </p>
                  )}
                  {!choice && result.votesByItem.has(row.itemId) && (
                    <p>{result.votesByItem.get(row.itemId)} 張有效票 · 搜尋納入</p>
                  )}
                  {issues.some(
                    (issue) => issue.code === 'hours-unknown' && issue.itemId === row.itemId,
                  ) && <p>{scheduleIssueText['hours-unknown']}</p>}
                </div>
              </li>
            )
          })}
        </ol>
      )}
      {!rows.length && <p>這份草稿沒有可安排的項目。</p>}
      {result.draft.destination && (
        <p>
          抵達 {result.draft.destination.name} · {formatMinute(finish)} ·{' '}
          {travelLegLabel(finalLeg)}
        </p>
      )}
      {issues
        .filter(({ hard }) => hard)
        .map((issue, index) => (
          <p
            key={`${issue.code}:${issue.itemId}:${index}`}
            className="notice notice-error"
            role="alert"
          >
            {issueMessage(issue)}
          </p>
        ))}
      {!!result.unplaced.length && (
        <>
          <h4>未排入本次草稿</h4>
          <ul className="smart-schedule-list">
            {result.unplaced.map(({ id, name, required, reasons, details }) => (
              <li key={id}>
                <div>
                  <strong>{name}</strong>
                  {required && <small>必去</small>}
                  <ul>
                    {reasons.includes('low-score') && <li>本次插入分數未達門檻。</li>}
                    {reasons.includes('not-selected') && <li>這個項目未被本次搜尋選入。</li>}
                    {details.map((issue) => (
                      <li key={issue.code}>{issueMessage(issue)}</li>
                    ))}
                  </ul>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
