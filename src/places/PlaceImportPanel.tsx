import { useEffect, useRef, useState } from 'react'
import { Upload } from 'lucide-react'
import { getFirebaseServices } from '../lib/firebase'
import { importKey } from './import-session'
import { getTripFirestore } from '../lib/firestore'
import { decodePlaceImportFile, inspectPlaceImportRow, parsePlaceImport } from './place-import'
import type { PlaceImportFields, PlaceImportRow } from './place-import'
import { placeCategories } from './place'
import { saveImportedPlace } from './place-store'
import type { Place, PlaceImportIdentity } from './place-store'
import './place-import.css'

interface Entry extends PlaceImportRow, PlaceImportIdentity {
  skip: boolean
  confirmed: boolean
  status: 'pending' | 'saved' | 'already-imported' | 'failed'
  error: string
}
interface Draft {
  batchId: string
  rows: Entry[]
}
const fields: (keyof PlaceImportFields)[] = [
  'name',
  'category',
  'latitude',
  'longitude',
  'stayMinutes',
  'sourceUrl',
  'address',
  'mapsUrl',
]
const labels: Record<keyof PlaceImportFields, string> = {
  name: '景點名稱',
  category: '分類',
  latitude: '緯度',
  longitude: '經度',
  stayMinutes: '停留分鐘',
  sourceUrl: '來源網址',
  address: '地址',
  mapsUrl: 'Google Maps 連結',
}

function restore(key: string): { draft: Draft | null; notice: string; error: string } {
  try {
    const raw = sessionStorage.getItem(key)
    if (!raw) return { draft: null, notice: '', error: '' }
    const data = JSON.parse(raw)
    if (
      !data ||
      typeof data.batchId !== 'string' ||
      !/^[A-Za-z0-9_-]{1,64}$/u.test(data.batchId) ||
      !Array.isArray(data.rows) ||
      !data.rows.length ||
      data.rows.length > 20
    )
      throw new Error()
    const rows: Entry[] = data.rows.map((saved: Entry, index: number) => {
      const row = saved?.fields
        ? { ...saved, fields: {
          ...saved.fields, address: saved.fields.address ?? '', mapsUrl: saved.fields.mapsUrl ?? '',
        } }
        : saved
      if (
        !row ||
        row.batchId !== data.batchId ||
        row.rowIndex !== index ||
        typeof row.placeId !== 'string' ||
        !/^[A-Za-z0-9_-]{1,128}$/u.test(row.placeId) ||
        !Number.isInteger(row.line) ||
        row.line < 1 ||
        !row.fields ||
        fields.some((field) => typeof row.fields[field] !== 'string') ||
        !Array.isArray(row.syntaxErrors) ||
        row.syntaxErrors.some((error) => typeof error !== 'string') ||
        (row.sourceWarnings !== undefined &&
          (!Array.isArray(row.sourceWarnings) ||
            row.sourceWarnings.some((warning) => typeof warning !== 'string'))) ||
        typeof row.skip !== 'boolean' ||
        typeof row.confirmed !== 'boolean'
      )
        throw new Error()
      return {
        ...inspectPlaceImportRow(row, []),
        batchId: row.batchId,
        placeId: row.placeId,
        rowIndex: index,
        skip: row.skip,
        confirmed: row.confirmed,
        status: 'pending',
        error: '',
      }
    })
    if (new Set(rows.map((row) => row.placeId)).size !== rows.length) throw new Error()
    return {
      draft: { batchId: data.batchId, rows },
      notice: '已恢復預覽，繼續時會向伺服器核對已匯入列。',
      error: '',
    }
  } catch {
    return {
      draft: null,
      notice: '',
      error: '無法讀取本分頁的匯入預覽。可清除本次預覽後重新輸入；正式收藏不受影響。',
    }
  }
}

export default function PlaceImportPanel({
  tripId,
  uid,
  places,
  canWrite,
  close,
}: {
  tripId: string
  uid: string
  places: Place[]
  canWrite: boolean
  close: () => void
}) {
  const key = importKey(uid, tripId)
  const [initial] = useState(() => restore(key))
  const [draft, setDraft] = useState(initial.draft)
  const [format, setFormat] = useState<'lines' | 'csv' | 'maps'>('lines')
  const [source, setSource] = useState('')
  const [notice, setNotice] = useState(initial.notice)
  const [error, setError] = useState(initial.error)
  const [busy, setBusy] = useState(false)
  const stop = useRef(false)
  const mounted = useRef(true)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    mounted.current = true
    heading.current?.focus()
    return () => {
      mounted.current = false
      stop.current = true
    }
  }, [])
  useEffect(() => {
    if (!canWrite) stop.current = true
  }, [canWrite])

  function persist(next: Draft): boolean {
    if (!mounted.current || getFirebaseServices().auth.currentUser?.uid !== uid) return false
    try {
      sessionStorage.setItem(key, JSON.stringify(next))
      if (mounted.current) setDraft(next)
      return true
    } catch {
      if (mounted.current)
        setError('無法保存本分頁的匯入識別，已停止送出。請保留此頁並確認瀏覽器儲存空間。')
      return false
    }
  }

  function preview() {
    const result = parsePlaceImport(source, format)
    setError(result.errors.join(' '))
    setNotice('')
    if (result.errors.length) return
    const batchId = crypto.randomUUID()
    persist({
      batchId,
      rows: result.rows.map((row, rowIndex) => ({
        ...row,
        batchId,
        rowIndex,
        placeId: crypto.randomUUID(),
        skip: false,
        confirmed: false,
        status: 'pending',
        error: '',
      })),
    })
  }

  function update(index: number, change: Partial<Entry>) {
    if (!draft || busy) return
    persist({
      ...draft,
      rows: draft.rows.map((row, position) =>
        position === index ? { ...row, ...change, error: '' } : row,
      ),
    })
    setNotice('')
  }

  const ownIds = new Set(draft?.rows.map((row) => row.placeId))
  const existing = places.filter((place) => !ownIds.has(place.id))
  const inspected =
    draft?.rows.map((row, index) =>
      inspectPlaceImportRow(row, [
        ...existing,
        ...(draft?.rows
          .filter((other, position) => position !== index && !other.skip)
          .map((other) => ({ name: other.fields.name, location: null })) ?? []),
      ]),
    ) ?? []
  const pending =
    draft?.rows.filter(
      (row) => !row.skip && row.status !== 'saved' && row.status !== 'already-imported',
    ) ?? []
  const blocked = draft?.rows.some(
    (row, index) =>
      !row.skip &&
      row.status !== 'saved' &&
      row.status !== 'already-imported' &&
      (!inspected[index].value || (inspected[index].duplicate && !row.confirmed)),
  )

  async function save() {
    if (!draft || busy || !canWrite || blocked || !pending.length) return
    if (!navigator.onLine) {
      setError('目前離線，尚未送出。預覽已保留，恢復連線後可重試。')
      return
    }
    if (!persist(draft)) return
    setBusy(true)
    setError('')
    setNotice('')
    stop.current = false
    let working = draft
    for (let index = 0; index < working.rows.length; index++) {
      const row = working.rows[index]
      if (stop.current || getFirebaseServices().auth.currentUser?.uid !== uid) break
      if (row.skip || row.status === 'saved' || row.status === 'already-imported') continue
      const value = inspected[index].value
      if (!value) continue
      let status: Entry['status'],
        message = ''
      try {
        status = await saveImportedPlace(getTripFirestore(), tripId, uid, row, value)
      } catch (reason) {
        status = 'failed'
        message =
          reason instanceof Error && !('code' in reason)
            ? reason.message
            : '未能確認匯入，請核對連線及旅程編輯權限後重試。'
      }
      working = {
        ...working,
        rows: working.rows.map((entry, position) =>
          position === index ? { ...entry, status, error: message } : entry,
        ),
      }
      if (!persist(working)) break
    }
    if (mounted.current) {
      const saved = working.rows.filter(
        (row) => row.status === 'saved' || row.status === 'already-imported',
      ).length
      const failed = working.rows.filter((row) => row.status === 'failed').length
      const remaining = working.rows.some((row) => !row.skip && row.status === 'pending')
      setNotice(
        `本批已確認匯入 ${saved} 筆，失敗 ${failed} 筆。${remaining ? '其餘列尚未送出，可繼續匯入。' : ''}`,
      )
      setBusy(false)
    }
  }

  async function fileSelected(file?: File) {
    if (!file) return
    try {
      if (file.size > 131072) throw new Error('匯入內容不可超過 128 KB。')
      const text = decodePlaceImportFile(new Uint8Array(await file.arrayBuffer()))
      if (mounted.current) {
        setSource(text)
        setFormat('csv')
        setError('')
      }
    } catch (reason) {
      if (mounted.current) setError(reason instanceof Error ? reason.message : '無法讀取檔案。')
    }
  }

  function clear() {
    if (busy) return
    try {
      sessionStorage.removeItem(key)
      setDraft(null)
      setSource('')
      setNotice('')
      setError('')
    } catch {
      setError('無法清除本次預覽，請確認瀏覽器儲存權限。')
    }
  }

  return (
    <section className="place-import" aria-labelledby="place-import-title">
      <div className="places-heading">
        <div>
          <p className="eyebrow">COLLECT YOUR NEXT ADVENTURE</p>
          <h3 id="place-import-title" tabIndex={-1} ref={heading}>
            一次收藏下一段旅程
          </h3>
        </div>
        <button className="button button-outlined" type="button" disabled={busy} onClick={close}>
          關閉批次匯入
        </button>
      </div>
      <p>貼上自己的景點清單，先預覽再儲存。每批最多 20 筆，旅程最多 60 個收藏。</p>
      <p className="place-import-hint">
        不會查詢外部網站或自動補造位置、營業時間。預覽只保存在本分頁，登出或切換帳號會清除，關閉分頁可能遺失。重試以伺服器收據核對；已匯入後的編輯或刪除不會被覆寫。
      </p>
      {error && (
        <p className="notice notice-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="notice notice-success" role="status">
          {notice}
        </p>
      )}
      {!canWrite && (
        <p className="notice notice-error" role="alert">
          {navigator.onLine
            ? '目前沒有編輯權限，無法送出匯入。'
            : '目前離線，預覽已保留。連線後重新確認旅程權限，再繼續匯入。'}
        </p>
      )}
      {!draft ? (
        <div className="place-import-source">
          <label className="form-field">
            匯入格式
            <select
              value={format}
              onChange={(event) => setFormat(event.target.value as 'lines' | 'csv' | 'maps')}
            >
              <option value="lines">多行文字：每行一個景點名稱</option>
              <option value="csv">CSV：欄位與多筆資料</option>
              <option value="maps">Google Maps：每行一個連結</option>
            </select>
          </label>
          <label className="form-field">
            匯入內容
            <textarea
              rows={7}
              value={source}
              onChange={(event) => setSource(event.target.value)}
              placeholder={
                format === 'maps'
                  ? 'https://www.google.com/maps/search/?api=1&query=景點名稱'
                  : format === 'lines'
                    ? '自己的展館\n自己的公園'
                    : '景點名稱,分類,緯度,經度,停留分鐘,來源\n自己的展館,人文古蹟,,,45,'
              }
            />
          </label>
          {format === 'maps' && (
            <p>
              只使用完整搜尋連結明示的文字或座標；請核對名稱。短連結及未知格式須手動補資料，不會展開、爬取或查詢外部網站。
            </p>
          )}
          {format === 'csv' && (
            <p>
              首列須含「景點名稱」或
              name。可選分類/category、緯度/lat、經度/lng、停留分鐘/stayMinutes、來源/sourceUrl；未填分類採其他、停留採
              45 分鐘，可在預覽修改。含逗號請用雙引號包覆，引號本身寫成兩個雙引號。
            </p>
          )}
          <label className="form-field">
            <span>
              <Upload size={16} aria-hidden="true" /> 或選擇 UTF-8 CSV 檔案（最多 128 KB）
            </span>
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={(event) => void fileSelected(event.target.files?.[0])}
            />
          </label>
          <div className="trip-actions">
            <button
              className="button button-primary"
              type="button"
              disabled={!canWrite}
              onClick={preview}
            >
              預覽匯入
            </button>
            {error && (
              <button className="button button-outlined" type="button" onClick={clear}>
                清除本次預覽
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          <ol className="place-import-rows" aria-label="匯入預覽">
            {draft.rows.map((row, index) => {
              const result = inspected[index]
              const completed = row.status === 'saved' || row.status === 'already-imported'
              return (
                <li className="place-import-row" key={row.placeId}>
                  <div className="place-card-heading">
                    <h4>原文第 {row.line} 列</h4>
                    <span>
                      {completed
                        ? row.status === 'saved'
                          ? '已匯入'
                          : '已匯入，本次未新增'
                        : row.skip
                          ? '將略過'
                          : row.status === 'failed'
                            ? '匯入失敗，可重試'
                            : '待確認'}
                    </span>
                  </div>
                  <fieldset disabled={busy || completed || !canWrite}>
                    <legend className="sr-only">第 {row.line} 列景點資料</legend>
                    <div className="place-import-fields">
                      {fields.map((field) => (
                        <label className="form-field" key={field}>
                          {labels[field]}
                          {field === 'category' ? (
                            <select
                              value={
                                Object.hasOwn(placeCategories, row.fields.category)
                                  ? row.fields.category
                                  : (Object.entries(placeCategories).find(
                                      ([, label]) => label === row.fields.category,
                                    )?.[0] ?? '')
                              }
                              onChange={(event) =>
                                update(index, {
                                  fields: { ...row.fields, category: event.target.value },
                                  confirmed: false,
                                })
                              }
                            >
                              <option value="" disabled>
                                請選擇分類
                              </option>
                              {Object.entries(placeCategories).map(([value, label]) => (
                                <option key={value} value={value}>
                                  {label}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <input
                              value={row.fields[field]}
                              inputMode={
                                field === 'latitude' || field === 'longitude'
                                  ? 'decimal'
                                  : field === 'stayMinutes'
                                    ? 'numeric'
                                    : undefined
                              }
                              maxLength={
                                field === 'name'
                                  ? 100
                                  : field === 'address'
                                    ? 240
                                    : field === 'sourceUrl' || field === 'mapsUrl'
                                      ? 1024
                                      : 40
                              }
                              onChange={(event) =>
                                update(index, {
                                  fields: { ...row.fields, [field]: event.target.value },
                                  confirmed: false,
                                })
                              }
                            />
                          )}
                        </label>
                      ))}
                    </div>
                    <label className="places-check">
                      <input
                        type="checkbox"
                        checked={row.skip}
                        onChange={(event) => update(index, { skip: event.target.checked })}
                      />{' '}
                      跳過此列
                    </label>
                    {!row.skip && result.duplicate && (
                      <div className="place-import-duplicate">
                        <p>與目前收藏或本批其他列同名。請核對位置，避免重複新增。</p>
                        <label className="places-check">
                          <input
                            type="checkbox"
                            checked={row.confirmed}
                            onChange={(event) =>
                              update(index, { confirmed: event.target.checked })
                            }
                          />{' '}
                          確認保留同名景點
                        </label>
                      </div>
                    )}
                  </fieldset>
                  {!row.skip && result.errors.length > 0 && (
                    <p className="notice notice-error" role="alert">
                      {result.errors.join(' ')}
                    </p>
                  )}
                  {!row.skip && <p className="place-import-hint">{result.warnings.join(' ')}</p>}
                  {row.error && (
                    <p className="notice notice-error" role="alert">
                      {row.error}
                    </p>
                  )}
                </li>
              )
            })}
          </ol>
          <div className="trip-actions">
            <button
              className="button button-primary"
              type="button"
              disabled={busy || !canWrite || blocked || !pending.length}
              onClick={() => void save()}
            >
              {busy ? '正在逐筆核對並匯入…' : `確認匯入 ${pending.length} 個景點`}
            </button>
            {busy ? (
              <button
                className="button button-outlined"
                type="button"
                onClick={() => {
                  stop.current = true
                }}
              >
                完成目前一列後暫停
              </button>
            ) : (
              <button className="button button-outlined" type="button" onClick={clear}>
                清除本次預覽
              </button>
            )}
          </div>
          <p className="place-import-hint">
            清除預覽只移除本機草稿，不會刪除已儲存的收藏。若有錯列，請修正或跳過；格式錯誤須清除預覽後修正原文。
          </p>
        </>
      )}
    </section>
  )
}
