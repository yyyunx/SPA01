import { test } from 'vitest'
import { greedySchedule } from '../../src/scheduling/greedy-schedule'
import { greedyWithLocalSearch } from '../../src/scheduling/local-search'
import { base, candidates, date } from '../fixtures/schedule-benchmark'

test('單日同一輸入，20 個候選加 4 個固定活動', async ({ bench }) => {
  await bench.compare(
    bench('Greedy Insertion', () => {
      greedySchedule(base, candidates, date)
    }),
    bench('Greedy Insertion + Local Search', () => {
      greedyWithLocalSearch(base, candidates, date)
    }),
  )
})
