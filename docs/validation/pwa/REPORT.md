# TripSync v1.2.0 PWA 驗收

本次在既有 [課程評分驗收](../grading-audit/REPORT.md) 之後加入 PWA。驗收以新手的安裝、離線重開及救援操作，以及熟手的原分頁更新、私人旅程與帳號切換為主。沿用該報告釘選版本的 Owl-Listener `heuristic-evaluation` 及 `ui-ux-pro-max`，重新檢查 PWA 影響的介面。瀏覽器自動化與專家走查屬於本次所使用的方法。

## 架構、安裝與快取

- Vite 7 使用 `vite-plugin-pwa` 2.0.0 與 Workbox 7.4.1 的 `injectManifest`。瀏覽器只安裝建置清單中的 HTML、CSS、JavaScript、公開景點索引、品牌圖示和首頁圖像。此版使用裝置提供的字型。各網站來源有獨立 Service Worker 與 Cache Storage。 [Vite PWA 自訂 Service Worker](https://vite-pwa-org.netlify.app/guide/inject-manifest.html) · [Workbox 預先快取](https://developer.chrome.com/docs/workbox/modules/workbox-precaching)
- 導覽先取線上版，離線時僅首頁、`/demo` 與 `/guest` 回到本機 App Shell。其他深層路由顯示需要連線，提供重試及返回本機旅程的入口。Firebase Auth、Firestore、邀請路徑與外部圖磚均無 Service Worker 動態快取。Firebase SDK 維持既有登入持久化和 Firestore 記憶體行為。
- 支援安裝的瀏覽器可由頁尾或瀏覽器選單選擇「安裝 TripSync」。Safari 可於 iOS 分享選單選「加入主畫面」。Manifest 使用 192、512 及 512 Maskable PNG，另提供 180 px Apple Touch Icon。已在獨立視窗中時，安裝入口隱藏。 [瀏覽器安裝說明](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable)
- 新 Service Worker 等候使用者操作。多個分頁開啟時會要求先完成其操作，退出其他分頁後可留在原分頁準備更新。啟用清理過期靜態資產，畫面等使用者點「重新整理此分頁」。仍有已偵測的景點或行程草稿時，該按鈕會要求先儲存或取消。Service Worker 不會主動重新整理分頁。

## 離線能力

| 功能 | 成功準備公開資產後 |
| --- | --- |
| 首頁及深層路由 | 首頁、`/demo`、`/guest` 可直接重開及重新整理。 |
| 旗艦示範 | 行程、收藏、三種排程方案、公平性、Trip Rescue 及示範帳務可在本機運算。 |
| 本機旅程 | 原分頁可重開、搜尋索引、建立收藏及手動編排，可使用相同本機排程和救援器。儲存範圍維持原分頁。 |
| 地圖與外部連結 | 底圖和 Google Maps 需要連線。收藏清單和時間軸可繼續操作。 |
| 登入、邀請與私人旅程 | 新開私人頁或匯入路由需連線。已在畫面的本機草稿仍依原流程保存，等連線後再提交共同資料。 |

## Nielsen 與響應式複評

| 原則 | 本次核對 |
| --- | --- |
| H1 系統狀態可見 | 離線、等待更新、更新就緒及草稿阻止重整各有可讀狀態。 |
| H2 貼近真實世界 | 提示使用繁中及 Safari 選單實際文字。 |
| H3 使用者能掌控 | 安裝及更新由使用者決定，原分頁草稿可以儲存或取消。 |
| H4 一致性與標準 | 沿用設計系統的文字按鈕、狀態語氣、圖示及可展開說明。 |
| H5 預防錯誤 | 多視窗先延後更新，私人離線導覽不顯示存取成功。 |
| H6 辨識優於回想 | 連線錯誤頁顯示台南示範及本機旅程；提示直接說明外部地圖限制。 |
| H7 彈性與效率 | 新手可用頁尾；熟手可由瀏覽器選單安裝，或繼續以分頁使用。 |
| H8 美觀簡約 | 頁首狀態只在離線或更新時顯示。操作說明可以展開。 |
| H9 協助辨識與修復錯誤 | 私人頁可重新載入，更新阻擋說明關閉其他分頁或先儲存的做法。 |
| H10 說明與文件 | iOS 於操作畫面提供說明，本檔與 README 保留資料邊界和步驟。 |

## 驗證範圍

Lighthouse 現行版以實際提供的分類執行。PWA 安裝條件、Manifest 與 Service Worker 狀態用 Chrome DevTools Protocol 獨立核對。 [Lighthouse 類別變更](https://developer.chrome.com/blog/update-install-criteria) · [Chrome DevTools PWA 指南](https://developer.chrome.com/docs/devtools/progressive-web-apps/)

首次未快取且完全離線時無法載入首頁。瀏覽器清除資料、限制儲存或回收快取時，需要重新連網準備。原生手機安裝的驗收狀態、測試結果與部署版本見下方紀錄。

## 本機結果與證據

| 項目 | 觀察結果 |
| --- | --- |
| 測試基準 | 評分版的 Manifest 請求在 Chromium 回傳 SPA HTML，新增的 Manifest 斷言確實失敗。 |
| Type Check、Lint、Unit | 通過，120 個單元測試。 |
| PWA Playwright | 4 個通過。實際讀取 Manifest 與圖示、由已控制頁面離線重開、驗證帳號路由連線提示、進入 Guest 並搜尋蓮池潭與套用本機公平方案。更新案例核對多分頁延後、草稿攔截、已儲存旅程續用及過期快取清除。 |
| RWD | Chromium 模擬 iPhone Safari 的瀏覽器識別資訊，檢查安裝說明。量測新增離線狀態在 320–1920 px 的九個寬度及 844×390 橫向，未發現整頁水平溢出。 |
| Chrome DevTools 與獨立視窗 | Windows Chrome 158.0.8127.108 取得 Manifest，安裝條件錯誤 0，頁面由 Service Worker 控制。以 Chrome App 視窗開啟時，實測 `display-mode: standalone` 及隱藏安裝按鈕。核對 PNG 實際尺寸及 Maskable 安全範圍。 [桌面視窗](evidence/desktop-standalone.png) · [圖示驗證](evidence/icon-dimensions.json) |
| Lighthouse | 13.8.0 的 Accessibility 100、Best Practices 100。初跑的 Best Practices 96 來自原頁還會要求未提供的 `favicon.ico`，明確指定品牌圖示後複驗無此錯誤。 [修正前](evidence/lighthouse-before-icon.json) · [修正後](evidence/lighthouse.json) |
| 正式與 QA 建置、Release Check | 通過，各自以對應的 Firebase Web 設定建置。正式建置的公開預先快取為 54 個檔案，約 4.2 MiB。 |

- [離線示範與三方案](evidence/offline-demo.png)、[訪客收藏](evidence/offline-guest.png)、[私人路由離線頁](evidence/offline-private.png)
- [原分頁更新與草稿保護](evidence/update-draft.png)、[模擬 iOS 安裝說明](evidence/ios-install-help.png)、[320 px 離線狀態](evidence/offline-320.png)
- [Playwright 規格](../../../tests/pwa/pwa.spec.ts)

PWA 新增套件使用於建置。npm 稽核新列出 `vite-plugin-pwa` 和 `workbox-build` 的中度項目，路徑經由建置使用的 `glob`。原有高嚴重度兩項沒有增加；production-only 的 `websocket-driver` 來自既有 Firebase Realtime Database 相依節點，本產品以 Firestore 運作。此次未改動 Firebase 依賴權限或計費。

Chrome 的獨立視窗驗收使用 App 模式啟動。此 Windows 工作階段的 DevTools 不提供 `PWA.install`，因此 Chrome 工具列最後一步安裝仍未驗證。Android、iPhone 或 iPad 的實體裝置安裝也未驗證。iOS 安裝說明及手機排版的測試使用 Playwright 模擬資料。

首次發布 CI 的標準 Chromium 與 Emulator 步驟通過，Firefox／WebKit 套件 44 通過、1 失敗。手機 WebKit 的離線草稿案例已收到儲存成功，重整後固定活動斷言先到達時限。重驗先等可見的時間軸，再保留原有固定活動與 10:30 的儲存斷言。手機 WebKit 單例複驗通過，零重試。 [首次 CI](https://github.com/yyyunx/SPA01/actions/runs/48539029342)

## 發布與 HTTPS 驗收

發布版本 `09b0fd26bcf4edd8041a99becba252b3f2183d09` 的完整 CI 通過。單元 120、Firestore Rules 78、Chromium 122、Firefox／WebKit 45、PWA 4 個通過，Type Check、Lint 及 Production Build 亦通過。Chromium 預設跳過 2 個須外部 OpenFreeMap 圖磚的案例；上一輪 [評分稽核](../grading-audit/REPORT.md) 已另開旗標完成兩個案例。 [發布版本](https://github.com/yyyunx/SPA01/commit/09b0fd26bcf4edd8041a99becba252b3f2183d09) · [GitHub Actions](https://github.com/yyyunx/SPA01/actions/runs/48541455965)

QA Hosting 版本 `f3cabe4add56d02d`。Manifest、Service Worker、圖示及頁面雜湊與建置相符。首次煙霧腳本的網路模擬尚未進入離線就開始導覽，改在確認 `navigator.onLine` 後複驗，證實 Service Worker 提供 Demo、Guest 及私人路由的離線畫面。回線後，兩個獨立測試帳號核對私人旅程恢復、登出及更換帳號後拒絕資料存取，Cache Storage 核對為公開資產。該次臨時帳號驗證後停用。 [QA](https://tripsync-qa-20261202.web.app) · [320 px 離線首頁](evidence/offline-320.png)

正式 Hosting 版本 `2fe7623d3b02809f`。核對專案對應、已發布靜態檔案雜湊、Service Worker `no-cache`、安裝條件、首頁、旗艦示範、離線 Guest、私人路由提示及回線後的登入保護，均通過。正式站煙霧測試沒有寫入正式使用者資料。 [正式網站](https://spa01-4f7cbdfb02.web.app)

QA 與正式皆在 2026-12-10 發布 Hosting，發布前確認 Spark 無帳單及線上 Firestore Rules 與驗證版本相符。前一版 QA Hosting 為 `4c548af22305a88d`，前一版正式 Hosting 為 `b619ca66d650a13c`。 [QA Hosting](https://console.firebase.google.com/project/tripsync-qa-20261202/hosting) · [正式 Hosting](https://console.firebase.google.com/project/spa01-4f7cbdfb02/hosting)
