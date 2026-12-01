# TripSync

使用 React、TypeScript 與 Firebase 的多人旅遊規劃平台。[TripSync 規格](https://github.com/yyyunx/SPA01/issues/1)

## 先體驗一趟旅程

啟動網站後，從首頁點「體驗虛構台南旅程」，或開啟 `/demo`。這個入口不需 Firebase 設定或登入。三位旅伴、票數、午餐訂位、消費與停留時間皆為虛構情境；景點名稱及座標沿用已標註來源的臺南市政府資料，營業時間不捏造，維持待確認。

1. 在「景點收藏」搜尋四草並收藏，切換虛構旅伴體驗投票。
2. 回到每日行程，產生公平性／多目標方案，查看指標、前後時間及路線、四法基準，再決定套用。
3. 切換第二天，新增固定活動或手動調整順序及時間。限制衝突會攔截儲存。
4. 在旅費分帳新增虛構支出，預覽均分，儲存後核對分類、預算、淨額與建議轉帳。

示範使用獨立 IndexedDB，只保存在此瀏覽器與網站來源；重新整理可續用。儲存遭拒絕或資料損壞會明示錯誤，不會用空白樣本冒充保存成功。確認重設只影響這份虛構示範。資料不會匯入私人帳號；不同裝置及瀏覽器不會同步。排程使用有向交通估算及手動覆寫，示意線不是道路導航。

也可從首頁選「建立自己的本機旅程」，或開啟 `/guest`。從空白輸入自己的旅程日期、景點、座標及已知營業時間，記下本人偏好，再使用三種目標、四法比較、手動編排與全部六種 Trip Rescue 事件。沒有虛構旅伴或他人的投票；本人偏好仍可參與公平性運算，但不能據此宣稱衡量真實團體滿意度。

自訂資料在此分頁的 sessionStorage 保存，重新整理可續用；關閉分頁或清除網站資料可能失去內容。每份資料有穩定識別及輸入／每日版本，救援套用重讀來源，行程及歷史一次保存，空間不足不會只寫入其中之一。此模式不呼叫 Auth／Firestore，也不宣稱本機內容受到 Firebase 成員授權保護。

按「登入並預覽匯入」可接續到私人帳號。先核對目前帳號及自己的旅程、收藏與日程，確認後逐步保存，全部完成才出現在正式清單；初始成員只有自己。本機偏好、虛構示範及救援歷史不會匯入，原稿也不會被刪除。失敗、離線或暫停後可恢復，同一帳號與來源不會重複建立旅程。換分頁後也可登入，從「匯入本機旅程」選擇本人未完成的匯入；新帳號不會沿用舊帳號的確認。已匯入的私人旅程可獨立修改，重送舊匯入不會將它重設。

## 目前可操作的私人功能

Firebase 帳號管理、私人旅程、角色邀請與即時協作、收藏投票、手動多日編排、地圖時間軸、團體公平性與多目標排程、六種事件的 Trip Rescue、救援版本與原子歷史、本機自訂旅程匯入，以及單幣別支出和結算摘要。私人資料由 Firestore Security Rules 驗證，虛構示範不代表雲端協作。分享匯出、個人預算及還款依已核准的後續 Tickets 開發，完整期末範圍見正式 Spec。

## 架構

React 工作區共用純 TypeScript 的限制驗證、排程／公平性／救援及整數分帳模組。私人資料透過 Firebase Auth 與 Firestore 交易及 Rules；虛構示範透過獨立 IndexedDB 交易，自訂訪客透過分頁 sessionStorage，核對各自版本與識別。MapLibre／OpenFreeMap 底圖失效時保留位置清單及本機操作。前端不持有伺服器私鑰，不使用付費後端服務。

## 本機環境

使用 Node.js 24.12 以上的 24 LTS 版本及 npm。執行 `npm ci` 後用 `npm run dev` 開啟本機網站。由 `.env.example` 建立 `.env.local`，填入同一個 Firebase Web 應用程式的公開 SDK 設定。`.env.local` 由 Git 忽略。`VITE_` 變數會編進用戶端，只能放公開設定。

僅操作虛構示範時可略過 `.env.local`。私人帳號需要有效設定，不能把 SDK 公開設定當作授權；正式存取仍由 Auth 與 Rules 決定。維持 Firebase Spark，不啟用付費方案。

需要與正式環境隔離時，可開啟 `VITE_USE_FIREBASE_EMULATORS=true` 並另開終端執行 `npm run emulators`。模擬器使用 `demo-tripsync` 專案 ID，測試資料僅寫入本機模擬器。

## 驗證

- `npm run typecheck` 及 `npm run lint`
- `npm test` 執行單元測試。
- `npm run test:emulators` 啟動 Firebase Auth、Firestore 模擬器，執行規則與瀏覽器測試。首次需用 `npx playwright install chromium` 安裝瀏覽器。CI 使用 Java 21。
- `npm run build` 產生 Hosting 可使用的靜態檔案。

Emulator 測試需 Java 21。示範可單獨用 `npx playwright test tests/e2e/demo.spec.ts` 驗證，不需啟動 Auth 或 Firestore。測試以桌面 Chromium 及 Pixel 7 模擬裝置執行；手機模擬不能冒充實機測量。

四法固定輸入與完整效能結果見 [T15 驗證報告](docs/validation/t15/README.md)。測量如實保留退步、限制、未達標與環境，不宣稱啟發式搜尋能證明無解。

## 部署邊界

`firebase.json` 將 `dist` 設為 Hosting 靜態目錄，所有路徑回到 `index.html`，支援 SPA 直接開啟。正式部署前檢查 Production Build、Auth／Firestore Rules、環境設定、成員授權、憑證與回歸結果。Hosting Emulator 可在本機檢查這份設定；本機驗收及 Build 不代表已正式發布。

正式部署及期末產品交付由 T32 處理，部署前必須取得使用者明確授權。SPA01 原始繳交與新版正式範圍的歷史保留在 [規格目錄](docs/spec/)。
