import { useId } from 'react'
import type { ReactNode } from 'react'
import { scheduleIssueText } from './itinerary-copy'
import { formatPreferenceRate } from './PreferenceSummary'
import { scheduleWeightPresets } from './schedule-preferences'
import type { PreviewOption, SchedulePreview } from './schedule-preview'

export function ScheduleComparison<T extends SchedulePreview>({
  options,
  active,
  required,
  disabled,
  pick,
  actions,
}: {
  options: readonly PreviewOption<T>[]
  active: T | null
  required: number
  disabled: boolean
  pick: (plan: T) => void
  actions?: ReactNode
}) {
  const heading = useId()
  const group = useId()
  return (
    <section className="schedule-comparison" aria-labelledby={heading}>
      <h4 id={heading}>方案比較</h4>
      <p>
        {options.length > 0
          ? `本次有 ${options.length} 個符合限制的不同方案。`
          : '本次尚未找到符合限制的完整方案。'}
      </p>
      {options.length > 0 && (
        <fieldset className="schedule-comparison-options" disabled={disabled}>
          <legend className="sr-only">選擇要預覽的方案</legend>
          {options.map(({ preset, proposal }) => {
            const { evaluation, unplaced } = proposal.result
            const metrics = proposal.preferences
            return (
              <article
                className="schedule-option"
                data-selected={active === proposal}
                key={preset}
              >
                <label>
                  <input
                    type="radio"
                    name={group}
                    checked={active === proposal}
                    onChange={() => pick(proposal)}
                  />
                  {scheduleWeightPresets[preset].label}
                </label>
                <dl>
                  <div>
                    <dt>最低／平均滿足率</dt>
                    <dd>
                      {formatPreferenceRate(metrics?.minimum ?? null)}／
                      {formatPreferenceRate(metrics?.average ?? null)}
                    </dd>
                  </div>
                  <div>
                    <dt>安排景點</dt>
                    <dd>{metrics?.selected ?? 0} 站</dd>
                  </div>
                  <div>
                    <dt>必去保留</dt>
                    <dd>
                      {required - unplaced.filter(({ required }) => required).length}／{required}
                    </dd>
                  </div>
                  <div>
                    <dt>移動</dt>
                    <dd>{evaluation.totalTravel} 分鐘</dd>
                  </div>
                  <div>
                    <dt>等待</dt>
                    <dd>{evaluation.totalWait} 分鐘</dd>
                  </div>
                </dl>
                {active === proposal && actions && (
                  <>
                    <p role="status">已選 {scheduleWeightPresets[preset].label} · 尚未儲存</p>
                    {!proposal.result.canApply && (
                      <p role="alert">此草稿還有排程限制，請查看下方原因。</p>
                    )}
                    {actions}
                  </>
                )}
                {unplaced.length > 0 && (
                  <details>
                    <summary>未排入 {unplaced.length} 站</summary>
                    <ul>
                      {unplaced.map(({ id, name, reasons }) => (
                        <li key={id}>
                          <strong>{name}</strong>
                          <p>
                            {reasons
                              .map((reason) =>
                                reason === 'low-score'
                                  ? '插入分數未達門檻。'
                                  : reason === 'not-selected'
                                    ? '這個景點未被本次搜尋選入。'
                                    : scheduleIssueText[reason],
                              )
                              .join(' ')}
                          </p>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </article>
            )
          })}
        </fieldset>
      )}
    </section>
  )
}
