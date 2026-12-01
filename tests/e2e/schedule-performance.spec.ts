import { expect, test } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import { cpus, platform, release } from 'node:os'

test('四法同輸入保留原始輸出與 20 候選加 4 固定活動的實測 p95', async ({
  page,
  browserName,
}, info) => {
  test.setTimeout(120000)
  await page.goto('/')
  const cpuRate = info.project.name.includes('手機') ? 4 : 1
  const session = await page.context().newCDPSession(page)
  await session.send('Emulation.setCPUThrottlingRate', { rate: cpuRate })
  try {
    const result = await page.evaluate(async () => {
      // 直接執行產品公開排程介面，測試資料不會隨產品打包或寫入 Firestore。
      const source = '/src/scheduling/baseline-comparison.ts'
      const fixture = '/tests/fixtures/schedule-benchmark.ts'
      const scheduler = '/src/scheduling/local-search.ts'
      const { compareBaselineSchedules } = await import(/* @vite-ignore */ source)
      const { greedyWithLocalSearch } = await import(/* @vite-ignore */ scheduler)
      const { base, candidates, date } = await import(/* @vite-ignore */ fixture)
      const original = {
        ...base,
        items: [
          ...candidates.slice(0, 4).map((candidate: { item: object }) => candidate.item),
          ...base.items,
        ],
      }
      const compare = () => compareBaselineSchedules(base, candidates, original, date)
      for (let warmup = 0; warmup < 5; warmup++) compare()
      const comparisonSamples: number[] = [],
        localSamples: number[] = []
      for (let sample = 0; sample < 50; sample++) {
        let started = performance.now()
        compare()
        comparisonSamples.push(performance.now() - started)
        started = performance.now()
        greedyWithLocalSearch(base, candidates, date)
        localSamples.push(performance.now() - started)
      }
      const summarize = (samples: number[]) => ({
        samples,
        p95: [...samples].sort((a, b) => a - b)[Math.ceil(samples.length * 0.95) - 1],
        maximum: Math.max(...samples),
      })
      return {
        input: { base, candidates, original, date },
        output: compare(),
        comparison: summarize(comparisonSamples),
        local: summarize(localSamples),
        userAgent: navigator.userAgent,
        hardwareConcurrency: navigator.hardwareConcurrency,
        measuredAt: new Date().toISOString(),
      }
    })
    expect(result.input.candidates).toHaveLength(20)
    expect(result.input.base.items).toHaveLength(4)
    expect(result.output.map((plan: { method: string }) => plan.method)).toEqual([
      'manual',
      'nearest',
      'greedy',
      'local',
    ])
    for (const plan of result.output) {
      for (const fixed of result.input.base.items)
        expect(
          plan.evaluation.rows.find((row: { itemId: string }) => row.itemId === fixed.id),
        ).toMatchObject({ starts: fixed.start })
    }
    const target = cpuRate === 1 ? 2000 : 3000
    const report = {
      ...result,
      environment: {
        project: info.project.name,
        browserName,
        cpuRate,
        cpu: cpus()[0]?.model,
        platform: platform(),
        release: release(),
        viewport: page.viewportSize(),
        node: process.version,
        note: 'Windows 主機的 Chromium；手機為 Pixel 7 裝置模擬及 4 倍 CPU 節流，並非實體手機。時間只含同步運算，不含網路、React 渲染與底圖。',
      },
      targetMs: target,
      localMetTarget: result.local.p95 <= target,
      comparisonMetTarget: result.comparison.p95 <= target,
    }
    await info.attach('四法實測與原始資料', {
      body: JSON.stringify(report, null, 2),
      contentType: 'application/json',
    })
    await mkdir('.scratch/benchmarks', { recursive: true })
    await writeFile(`.scratch/benchmarks/t15-${cpuRate}.json`, JSON.stringify(report, null, 2))
    // 先保存超標資訊，再讓效能回歸明確失敗。
    expect(result.local.p95).toBeLessThanOrEqual(target)
    expect(result.comparison.p95).toBeLessThanOrEqual(target)
  } finally {
    await session.send('Emulation.setCPUThrottlingRate', { rate: 1 })
  }
})
