import { spawnSync } from 'node:child_process'

const result = spawnSync(
  process.execPath,
  [
    'node_modules/@playwright/test/cli.js',
    'test',
    'heuristic-fixes',
    'ui-polish',
    'demo.spec',
    'itinerary.spec',
    'itinerary-order.spec',
    'place-import',
    'guest-recovery',
    'place-discovery',
    ...process.argv.slice(2),
  ],
  { env: { ...process.env, TRIPSYNC_CROSS_BROWSER: '1' }, stdio: 'inherit' },
)
if (result.error) throw result.error
process.exitCode = result.status ?? 1
