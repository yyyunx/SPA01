import { lstat, mkdir, mkdtemp, realpath, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const root = await realpath(fileURLToPath(new URL('..', import.meta.url)))
const scratch = join(root, '.scratch')
const output = join(root, 'dist')
await mkdir(scratch, { recursive: true })
if ((await realpath(scratch)) !== scratch) throw new Error('建置暫存目錄的位置不符。')

// 先產生完整的新版本，避免 Vite 在 Windows 清理既有產物時中止建置。
const staging = await mkdtemp(join(scratch, 'build-'))
const next = join(staging, 'next')
const previous = join(staging, 'previous')
let movedPrevious = false
let preserveBackup = false

async function moveDirectory(from, to) {
  for (let retry = 0; ; retry++) {
    try {
      await rename(from, to)
      return
    } catch (error) {
      if (process.platform !== 'win32' || !['EPERM', 'EBUSY'].includes(error.code) || retry === 5)
        throw error
      await delay(50 * 2 ** retry)
    }
  }
}

try {
  await build({ root, build: { outDir: next } })

  const existing = await lstat(output).catch((error) => {
    if (error.code === 'ENOENT') return null
    throw error
  })
  if (existing) {
    if (!existing.isDirectory() || (await realpath(output)) !== output) {
      throw new Error('正式建置目錄的位置不符。')
    }
    await moveDirectory(output, previous)
    movedPrevious = true
  }

  try {
    await moveDirectory(next, output)
  } catch (error) {
    if (movedPrevious) {
      preserveBackup = true
      await moveDirectory(previous, output)
      preserveBackup = false
    }
    throw error
  }
} finally {
  if (!preserveBackup) await rm(staging, { recursive: true, force: true })
}
