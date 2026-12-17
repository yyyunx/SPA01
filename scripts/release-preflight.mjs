import { readFile, readdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { loadEnv } from 'vite'

// 只驗證現有目標與產物；不呼叫部署 API，也不輸出環境變數值。
const project = 'spa01-4f7cbdfb02'
const config = JSON.parse(await readFile('firebase.json', 'utf8'))
const aliases = JSON.parse(await readFile('.firebaserc', 'utf8'))
const env = loadEnv('production', process.cwd(), 'VITE_')
if (aliases.projects.default !== project || env.VITE_FIREBASE_PROJECT_ID !== project)
  throw new Error('Firebase 正式專案 ID 不一致。')
for (const key of ['VITE_FIREBASE_API_KEY', 'VITE_FIREBASE_AUTH_DOMAIN', 'VITE_FIREBASE_APP_ID'])
  if (!env[key]) throw new Error(`缺少正式設定：${key}`)
if (env.VITE_USE_FIREBASE_EMULATORS === 'true') throw new Error('發布前請停用 Emulator 設定。')
if (
  config.hosting.public !== 'dist' ||
  config.firestore.rules !== 'firestore.rules' ||
  !config.hosting.rewrites.some((r) => r.source === '**' && r.destination === '/index.html')
)
  throw new Error('Hosting 路由或正式 Rules 路徑不符。')
await readFile('dist/index.html')
for (const file of await readdir('dist', { recursive: true })) {
  if (/(?:\.env|service.?account|credentials|\.pem$)/iu.test(file))
    throw new Error('建置產物含不應發布的檔名。')
  if (!/\.(?:js|html|json|map)$/u.test(file)) continue
  const contents = await readFile('dist/' + file, 'utf8')
  if (/BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY|"private_key"\s*:/u.test(contents))
    throw new Error('建置產物疑似含私鑰。')
  const demoKey = env.VITE_GOOGLE_MAPS_DEMO_KEY?.trim()
  if (demoKey && contents.includes(demoKey)) throw new Error('正式產物含本機地圖測試金鑰。')
  if (contents.includes('demo-tripsync')) throw new Error('正式產物含測試專案識別。')
}
const rulesHash = createHash('sha256')
  .update(await readFile('firestore.rules'))
  .digest('hex')
console.log(
  JSON.stringify(
    {
      project,
      hostingSite: project,
      rules: 'firestore.rules',
      rulesSha256: rulesHash,
      checks: '正式設定、SPA 路由、產物無私鑰／測試專案',
      deployed: false,
    },
    null,
    2,
  ),
)
