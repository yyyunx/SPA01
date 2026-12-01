import { expect, test } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import { cpus, platform, release } from 'node:os'
import type { ScheduleCandidate } from '../../src/scheduling/greedy-schedule'

test('新版三預設與單次救援：20 候選及 4 固定活動的實測 p95', async ({ page }, info) => {
  test.setTimeout(180000)
  await page.goto('/')
  const cpuRate = info.project.name.includes('手機') ? 4 : 1,
    session = await page.context().newCDPSession(page)
  await session.send('Emulation.setCPUThrottlingRate', { rate: cpuRate })
  try {
    const result = await page.evaluate(async () => {
      const fixture = '/tests/fixtures/schedule-benchmark.ts',
        comparison = '/src/scheduling/compare-schedules.ts',
        rescue = '/src/scheduling/rescue-plan.ts'
      const { base, candidates, date } = await import(/* @vite-ignore */ fixture)
      const { compareFairSchedules } = await import(/* @vite-ignore */ comparison)
      const { rescuePlan } = await import(/* @vite-ignore */ rescue)
      const votes = (candidates as ScheduleCandidate[]).flatMap((c, i) =>
        Array.from({ length: i % 4 }, (_, v) => ({
          placeId: c.item.placeId!,
          voterId: 'benchmark-voter-' + v,
        })),
      )
      const compare = () => compareFairSchedules(base, candidates, votes, { date })
      const rescueOnce = () =>
        rescuePlan(
          base,
          candidates,
          votes,
          { kind: 'delay', availableAt: 570 },
          { ...date, now: 550, location: { lat: 22.99, lng: 120.2 } },
        )
      for (let n = 0; n < 3; n++) {
        compare()
        rescueOnce()
      }
      const comparisonSamples: number[] = [],
        rescueSamples: number[] = []
      for (let n = 0; n < 20; n++) {
        let start = performance.now()
        compare()
        comparisonSamples.push(performance.now() - start)
        start = performance.now()
        rescueOnce()
        rescueSamples.push(performance.now() - start)
      }
      const summarize = (samples: number[]) => ({
        samples,
        p95: [...samples].sort((a, b) => a - b)[Math.ceil(samples.length * 0.95) - 1],
        maximum: Math.max(...samples),
      })
      const output = compare(),
        rescued = rescueOnce()
      return {
        candidateCount: candidates.length,
        fixedCount: base.items.length,
        comparison: summarize(comparisonSamples),
        rescue: summarize(rescueSamples),
        planCount: output.plans.length,
        rescueCanApply: rescued.canApply,
        userAgent: navigator.userAgent,
        measuredAt: new Date().toISOString(),
      }
    })
    const target = cpuRate === 1 ? 2000 : 3000
    const report = {
      ...result,
      targetMs: target,
      comparisonMetTarget: result.comparison.p95 <= target,
      rescueMetTarget: result.rescue.p95 <= target,
      environment: {
        cpu: cpus()[0]?.model,
        platform: platform(),
        release: release(),
        node: process.version,
        cpuRate,
        viewport: page.viewportSize(),
        note: 'Chromium 桌面及 Pixel 7 + 4 倍 CPU 節流，非實機；只量同步排程，不含 UI／網路。',
      },
    }
    await mkdir('.scratch/benchmarks', { recursive: true })
    await writeFile(`.scratch/benchmarks/t30-${cpuRate}.json`, JSON.stringify(report, null, 2))
    await info.attach('新版效能量測', {
      body: JSON.stringify(report, null, 2),
      contentType: 'application/json',
    })
    expect(result.candidateCount).toBe(20)
    expect(result.fixedCount).toBe(4)
    expect(result.planCount).toBeGreaterThan(0)
    expect(result.rescueCanApply).toBe(true)
    expect(result.comparison.p95).toBeLessThanOrEqual(target)
    expect(result.rescue.p95).toBeLessThanOrEqual(target)
  } finally {
    await session.send('Emulation.setCPUThrottlingRate', { rate: 1 })
    await session.detach()
  }
})
