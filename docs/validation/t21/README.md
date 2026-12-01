# T21 免登入雙模式與本機救援

對應 [Issue #22](https://github.com/yyyunx/SPA01/issues/22)、E04、US42／US46、AC17。T16 的虛構示範保留，新增 `/guest` 自訂空白旅程；登入後預覽及匯入屬 T21B，尚未宣稱交付。

## 實際功能與邊界

首頁有虛構台南及自己的本機旅程兩入口。自訂日期一至七天、最多六十個本人輸入收藏，未知座標與營業時間不補造。本人偏好只有 `local-self`，沒有虛構成員、他人票數或匿名 Firebase 帳號。一次排程最多二十候選，三預設及四法基準使用同一勾選集合；完整原序的前後比較另保留被取消候選的票數及移除資訊。

自訂來源為分頁 sessionStorage，`kind: custom-guest`、穩定 localId、全域與每日 revision；重新整理續用，關閉分頁或清除資料可能失去內容。虛構來源仍為獨立 IndexedDB，重設互不影響。公開流程網路監看不得出現 Auth／Firestore 請求，正式 Rules 未放寬。此本機存取與衝突檢查不代表 Firebase 身分保護或跨分頁交易。

共用 `LocalSchedule`、編排欄位、三預設／四法、前後比較及智慧摘要；六類事件共用 `RescueWorkspace`、原排程器與 `composeRescueDay`。本機預覽分開保存事件／候選／來源版本，採用重讀持久來源並重算、拒絕過期版本，日程與歷史一次 setItem。QuotaExceededError 時兩者都不變，重試可成功，同操作重送不重複保存。一般編排不可刪改已完成項目及救援前綴、原時刻或錨點。私人救援繼續使用既有 Firestore 交易、角色檢查及原子歷史。

## TDD 證據

- 建立、景點與偏好公開介面先因模組缺漏失敗，再以實際公平性模組取得一人偏好滿足率 100%。
- 訪客入口／保存／比較介面先因缺漏失敗。持久來源較新時，原錯誤畫面卸載手動草稿；新增驗收抓到後，改為保留草稿並更新來源提示，不接受舊版本。
- 本機表單離線建立先無法顯示旅程，新增明確 local 模式後通過；私人表單保留連線限制。
- 共用救援完整日程測試先因模組不存在失敗，實作後保留已完成早餐、未來 12:00 固定午餐與救援錨點。
- 本機救援先因公開預覽介面不存在失敗，接著因找不到救援入口失敗；完成儲存及共用介面後通過。
- 超過二十收藏先缺少候選勾選介面；新增後，多目標與四法共用選取集合。
- 取消已排有票候選的原序票數先得到 `0 → 0`，正確期待 `1 → 0` 未更動；改用完整候選計算前後比較後通過。
- Standards 審查發現歷史事件缺少 itemIds 仍通過。三個缺欄位案例先實際失敗，再按 closure／cancel／rain 種類強制檢查後通過。
- 本機救援衝突後重新讀取先仍使預覽按鈕 disabled；同步外層來源 revision 後可重新預覽及套用，保留舊版本拒絕。

交通 UI 驗收資料明訂公園開放 10:00–12:00，讓該情境必須在午餐前使用回報的 40 分鐘路段。原先未知開放時間允許排到午餐後，排程器合法改走其他路段；修正測試資料以建立明確期待，沒有改變交通分鐘預期或限制合法重排。

## 驗證結果

| 驗證 | 最終實際結果 |
|---|---|
| Type Check、Lint、Production Build | 通過 |
| 單元測試 | 86 項通過 |
| 正式 Rules／Auth、Firestore Emulator | 57 項通過，新增匿名建立與改寫拒絕斷言，正式規則未變更 |
| 完整桌面 Chromium／Pixel 7 回歸 | 80 項通過，包含雙裝置實際底圖、Google 登入、多人協作、分帳、私人與本機救援 |
| 本機專屬操作 | 完整回歸內含 18 項桌面／手機驗收；監看公開流程無 Auth／Firestore 請求 |
| 圖像 QA | 已檢視桌面／手機救援預覽、固定與已過項目、套用與歷史操作 |
| Hosting Emulator／Production Build | 桌面與手機走新增景點、方案比較、套用、救援與重新整理歷史；SPA rewrite 通過，零 Auth／Firestore 請求、零 pageerror、無全頁水平溢出 |

第一輪完整回歸實際為 74 通過、4 失敗。兩項 Google 登入仍尋找已更名的首頁「開始規劃」連結；改走正式頁首登入入口，保留真正 Emulator Google popup、暱稱與私人工作階段斷言。另有手機底圖保存與登入狀態等待逾時，未跳過或放寬預期；最終重新執行包含實際底圖的整套 80 項全部通過。最終整套用時 6.6 分鐘，這是本次測試執行時間，不是產品效能保證。

Production Build 的實際 Hosting Emulator 結果見 [hosting-emulator.json](hosting-emulator.json)。另檢視正式編譯版本的手機方案比較；單一可行非支配安排如實只呈現一方案，不冒充三個不同結果。尚未正式部署。

## Spec 審查

獨立代理依正式 Spec 與 Issue #22 審查目前 WIP；最後來源同步修正複查無待修問題。

## Standards 審查

獨立代理發現一項歷史格式驗證缺口，已先觀察失敗再修正，複查無剩餘同類問題。最終新增 Hosting 驗證腳本及來源同步修正複查亦無待修問題。

## 重現與限制

`npm test`、`npm run typecheck`、`npm run lint`、`npm run build`，以及 `TRIPSYNC_REAL_MAP=1 npm run test:emulators`。Windows 用 PowerShell 設定環境變數。完整回歸包含 Auth／Firestore Emulator 及桌面 Chromium／Pixel 7；手機為模擬裝置，並非實機效能保證。

Production Build 的 SPA 路由、公開雙模式與自訂預覽／採用／救援／重新整理歷史另以 `firebase emulators:exec --only hosting --project demo-tripsync "node scripts/verify-guest-hosting.mjs"` 驗證。兩種 Emulator 執行須分開，避免同時啟動 hub。沒有正式部署、變更 Firebase 付費方案或新增外部爬蟲／天氣 API。

沿用 T16 已記錄的開發工具鏈 moderate 漏洞與 MapLibre 大型按需載入 chunk 限制，由既有 T31 統一處理；沒有新增套件或宣稱全部相依零漏洞。使用者原本未追蹤的 Spec Word／PDF 保留原狀。
