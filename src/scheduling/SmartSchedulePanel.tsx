import { Sparkles } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { getTripFirestore } from '../lib/firestore'
import { BaselineComparison, BeforeAfterComparison } from './BeforeAfterComparison'
import type { BaselinePlan } from './baseline-comparison'
import { DayChangedError, DayReviewError, ScheduleInputsChangedError } from './day-store'
import { scheduleCandidateLimit } from './greedy-schedule'
import { scheduleIssueText, travelLegLabel } from './itinerary-copy'
import { formatMinute } from './ItineraryEditor'
import { destinationId, originId } from './manual-day'
import type { ScheduleIssue } from './manual-day'
import { PreferenceSummary } from './PreferenceSummary'
import { ScheduleComparison } from './ScheduleComparison'
import {
  createSmartComparisons,
  createBaselineComparisons,
  createSmartDraft,
  defaultScheduleSelection,
  publishSmartDraft,
  readSmartScheduleInputs,
} from './smart-schedule-store'
import type { SmartDraft, SmartScheduleOption } from './smart-schedule-store'
import './smart-schedule.css'

type Inputs = Awaited<ReturnType<typeof readSmartScheduleInputs>>
type Reading =
  | { status: 'loading' }
  | { status: 'ready'; inputs: Inputs }
  | { status: 'error'; message: string }

const scoreNumber = new Intl.NumberFormat('zh-TW', { maximumFractionDigits: 3 })

function scheduleError(error: unknown, fallback: string) {
  return error instanceof ScheduleInputsChangedError ||
    error instanceof DayChangedError ||
    error instanceof DayReviewError
    ? error.message
    : fallback
}

export function SmartScheduleSummary({ proposal }: { proposal: SmartDraft }) {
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
      {preferences && <PreferenceSummary metrics={preferences} />}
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

export function SmartSchedulePanel({
  tripId,
  viewerId,
  day,
  timeZone,
  latestDayRevision,
  connected,
  dismiss,
  applied,
}: {
  tripId: string
  viewerId: string
  day: number
  timeZone: string
  latestDayRevision: number
  connected: boolean
  dismiss: () => void
  applied: () => void
}) {
  const db = getTripFirestore()
  const heading = useRef<HTMLHeadingElement | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [reading, setReading] = useState<Reading>({ status: 'loading' })
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [fairness, setFairness] = useState(true)
  const [comparison, setComparison] = useState<SmartScheduleOption[] | null>(null)
  const [baselines, setBaselines] = useState<BaselinePlan[] | null>(null)
  const [proposal, setProposal] = useState<SmartDraft | null>(null)
  const [error, setError] = useState('')
  const [expired, setExpired] = useState(false)
  const [applying, setApplying] = useState(false)

  useEffect(() => {
    heading.current?.focus()
  }, [])

  useEffect(() => {
    let current = true
    void readSmartScheduleInputs(db, tripId, day, timeZone).then(
      (inputs) => {
        if (!current) return
        setSelected(defaultScheduleSelection(inputs.candidates))
        setReading({ status: 'ready', inputs })
      },
      (reason) => {
        if (current)
          setReading({
            status: 'error',
            message: scheduleError(reason, '目前無法讀取排程資料。請確認連線與旅程權限。'),
          })
      },
    )
    return () => {
      current = false
    }
  }, [db, tripId, day, timeZone, attempt])

  const inputs = reading.status === 'ready' ? reading.inputs : undefined
  const staleDay = inputs && latestDayRevision > inputs.dayRevision

  function reload() {
    setProposal(null)
    setComparison(null)
    setBaselines(null)
    setReading({ status: 'loading' })
    setError('')
    setExpired(false)
    setAttempt((current) => current + 1)
  }

  function generate() {
    if (!inputs || staleDay || expired) return
    setError('')
    try {
      setBaselines(createBaselineComparisons(inputs, selected))
      if (fairness) {
        const outcomes = createSmartComparisons(inputs, selected, viewerId)
        setComparison(outcomes.plans)
        setProposal(outcomes.plans[0]?.proposal ?? outcomes.diagnostic)
      } else {
        setComparison(null)
        setProposal(createSmartDraft(inputs, selected))
      }
    } catch (reason) {
      setBaselines(null)
      setComparison(null)
      setProposal(null)
      setError(reason instanceof Error ? reason.message : '目前無法產生智慧草稿。')
    }
  }

  async function apply() {
    if (!proposal?.result.canApply || staleDay || expired || applying || !connected) return
    setApplying(true)
    setError('')
    try {
      await publishSmartDraft(db, tripId, proposal)
      applied()
    } catch (reason) {
      setExpired(
        reason instanceof ScheduleInputsChangedError ||
          reason instanceof DayChangedError ||
          reason instanceof DayReviewError,
      )
      setError(scheduleError(reason, '智慧草稿尚未套用，請確認連線與編排權限。'))
    } finally {
      setApplying(false)
    }
  }

  return (
    <section className="smart-schedule" aria-label="智慧排程草稿" id="smart-schedule">
      <div className="smart-schedule-header">
        <div>
          <h3 ref={heading} tabIndex={-1}>
            <Sparkles size={20} aria-hidden="true" /> 智慧排程草稿
          </h3>
          <p>依收藏、有效票數與當日限制產生 Greedy Insertion + Local Search 草稿。</p>
        </div>
        <button className="text-button" type="button" disabled={applying} onClick={dismiss}>
          關閉草稿
        </button>
      </div>
      {reading.status === 'loading' && <p role="status">正在讀取最新排程輸入…</p>}
      {reading.status === 'error' && (
        <p className="notice notice-error" role="alert">
          {reading.message}
        </p>
      )}
      {error && (
        <p className="notice notice-error" role="alert">
          {error}
        </p>
      )}
      {staleDay && (
        <p className="notice notice-error" role="alert">
          旅伴已更新這天的行程，請重新讀取排程輸入。
        </p>
      )}
      {!connected && (
        <p className="notice" role="status">
          正在等待連線與編排權限。
        </p>
      )}
      {(staleDay || expired || reading.status === 'error') && (
        <button
          className="button button-outlined"
          type="button"
          disabled={!connected || applying}
          onClick={reload}
        >
          重新讀取排程輸入
        </button>
      )}
      {inputs && (
        <>
          <label className="smart-preference-mode">
            <input
              type="checkbox"
              checked={fairness}
              disabled={applying}
              onChange={(event) => {
                setFairness(event.target.checked)
                setProposal(null)
                setComparison(null)
                setBaselines(null)
              }}
            />
            納入團體公平性
          </label>
          <fieldset
            className="smart-schedule-candidates"
            disabled={Boolean(staleDay) || expired || applying}
          >
            <legend>
              候選景點 {selected.size}／{scheduleCandidateLimit}
            </legend>
            {inputs.candidates.length > 0 ? (
              <ul className="smart-schedule-list" aria-label="候選景點">
                {inputs.candidates.map(({ item, votes, required }) => (
                  <li key={item.id}>
                    <label>
                      <input
                        type="checkbox"
                        checked={selected.has(item.id)}
                        disabled={
                          required ||
                          (!selected.has(item.id) && selected.size >= scheduleCandidateLimit)
                        }
                        onChange={(event) => {
                          const next = new Set(selected)
                          if (event.target.checked) next.add(item.id)
                          else next.delete(item.id)
                          setSelected(next)
                          setProposal(null)
                          setComparison(null)
                          setBaselines(null)
                        }}
                      />
                      <span>{item.name}</span>
                      <small>
                        {required ? '必去 · ' : ''}
                        {votes} 票
                      </small>
                    </label>
                  </li>
                ))}
              </ul>
            ) : (
              <p>沒有可加入的收藏景點。</p>
            )}
          </fieldset>
          <button
            className="button button-outlined"
            type="button"
            disabled={Boolean(staleDay) || expired || applying}
            onClick={generate}
          >
            產生智慧草稿
          </button>
        </>
      )}
      {comparison && (
        <ScheduleComparison
          options={comparison}
          active={proposal}
          required={inputs?.candidates.filter(({ required }) => required).length ?? 0}
          disabled={applying}
          pick={setProposal}
        />
      )}
      {proposal && (
        <>
          {baselines && inputs && (
            <>
              <BeforeAfterComparison
                before={inputs.original}
                after={proposal.result}
                candidates={inputs.candidates}
              />
              <details className="baseline-details">
                <summary>四法比較與方法說明</summary>
                <BaselineComparison plans={baselines} />
              </details>
            </>
          )}
          <SmartScheduleSummary proposal={proposal} />
          <button
            className="button button-primary"
            type="button"
            disabled={
              !proposal.result.canApply || !connected || Boolean(staleDay) || expired || applying
            }
            onClick={() => void apply()}
          >
            {applying ? '正在套用…' : '套用到共用行程'}
          </button>
        </>
      )}
    </section>
  )
}
