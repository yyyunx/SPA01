# 最終自動驗收結果

環境：Windows、Node 24、Auth／Firestore Emulator `demo-tripsync`，桌面及 Pixel 7 Chromium。未正式部署。

- Type Check、Lint、正式 Build、release preflight：通過。
- 完整單元：28 檔、122 項通過。
- 完整 Rules：18 檔、79 項通過。
- 完整瀏覽器：114 項通過、2 項外部真實地圖預設略過；外部地圖另以 `TRIPSYNC_REAL_MAP=1` 單獨執行，桌面及手機 2 項皆通過，合計 116 項已驗證，結果見 `real-map.log`。
- 正式 dist 的 Hosting Emulator：桌面／手機示範與訪客、SPA 深層路由、底圖失效、無 Firebase 呼叫／頁面例外／水平溢出檢查通過。
- 依賴 audit：0 high、0 critical；14 moderate 為開發 CLI 鏈，原始結果見 `audit.json`。無正式執行期弱點。
- 正式專案 ACTIVE，Hosting default site 已確認；Cloud Billing `billingEnabled: false`。線上仍為 deny-all 舊 Rules，本機新 Rules SHA 與線上版本已留紀錄。

20 候選＋4 固定活動，3 次暖機、20 筆原始樣本：

| 環境 | 三預設比較 p95 | 單次救援 p95 | 目標 |
| --- | ---: | ---: | ---: |
| 桌面 Chromium | 197.6 ms | 46.7 ms | ≤ 2000 ms |
| Pixel 7 模擬、CPU 節流 4 倍 | 231.1 ms | 62.0 ms | ≤ 3000 ms |

原始樣本與環境見 `performance-desktop.json`、`performance-mobile.json`；只量同步運算，不包含 UI、網路或真實手機，不宣稱演算法改善幅度。完整回歸只集中執行一次，外部地圖獨立補跑，沒有重新驗證所有無關功能。

T19 已確認為狀態漏更新並結案。T29 開發及自動驗證完成；T24–T26、T29 的原生驗收，與相依的 T30–T32，仍需依 `MANUAL_AND_RELEASE.md` 完成後才能結案及正式發布。
