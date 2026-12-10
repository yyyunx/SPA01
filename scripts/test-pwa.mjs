import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build, preview } from 'vite'

const root = await realpath(fileURLToPath(new URL('..', import.meta.url)))

if (process.argv[2] === 'preview') {
  const outDir = process.env.TRIPSYNC_PWA_TEST_DIST
  if (!outDir) throw Error('缺少 PWA 測試建置目錄。')
  const server = await preview({
    root,
    build: { outDir },
    preview: { host: '127.0.0.1', port: 4175, strictPort: true },
  })
  server.printUrls()
} else {
  const scratch = join(root, '.scratch')
  await mkdir(scratch, { recursive: true })
  if ((await realpath(scratch)) !== scratch) throw Error('PWA 測試暫存目錄位置不符。')
  const outDir = await mkdtemp(join(scratch, 'pwa-test-'))
  try {
    await build({ root, build: { outDir } })
    const result = spawnSync(process.execPath, [
      'node_modules/@playwright/test/cli.js', 'test', '--config', 'playwright.pwa.config.ts', ...process.argv.slice(2),
    ], { cwd: root, env: { ...process.env, TRIPSYNC_PWA_TEST_DIST: outDir }, stdio: 'inherit' })
    if (result.error) throw result.error
    process.exitCode = result.status ?? 1
  } finally {
    if ((await realpath(outDir)) === outDir) {
      await rm(outDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    }
  }
}
