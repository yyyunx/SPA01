import { Sparkles } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { getTripFirestore } from '../lib/firestore'
import { BaselineComparison, BeforeAfterComparison } from './BeforeAfterComparison'
import type { BaselinePlan } from './baseline-comparison'
import { DayChangedError, DayReviewError, ScheduleInputsChangedError } from './day-store'
import { scheduleCandidateLimit } from './greedy-schedule'
import { SmartScheduleSummary } from './SmartScheduleSummary'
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

function scheduleError(error: unknown, fallback: string) {
  return error instanceof ScheduleInputsChangedError ||
    error instanceof DayChangedError ||
    error instanceof DayReviewError
    ? error.message
    : fallback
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
          actions={
            <div className="trip-actions" role="group" aria-label="智慧草稿操作">
              <button
                className="button button-primary"
                type="button"
                disabled={
                  !proposal?.result.canApply ||
                  !connected ||
                  Boolean(staleDay) ||
                  expired ||
                  applying
                }
                onClick={() => void apply()}
              >
                {applying ? '正在套用…' : '套用到共用行程'}
              </button>
              <button
                className="button button-outlined"
                type="button"
                disabled={applying}
                onClick={dismiss}
              >
                關閉方案預覽
              </button>
            </div>
          }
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
        </>
      )}
    </section>
  )
}
