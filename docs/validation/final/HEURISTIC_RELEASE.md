# TripSync v1.0.0 可用性修正與驗收

變更與原始證據對照見 [六項修正的複評](../heuristic-evaluation/RE-EVALUATION.md)。本次採用原始嚴重度與 Nielsen 十大原則，修正涵蓋三帳號同名辨識、邀請摘要、角色說明、首頁登入狀態、手機排程及救援用語。

## 測試記錄

| 檢查 | 結果與證據 |
| -- | -- |
| Type Check、Lint | 本機通過。 |
| Unit | 113 項通過，含同名旅伴的旅程辨識碼。 |
| Firestore Rules | 77 項通過，含有效邀請摘要的欄位及讀取權限。 |
| Chromium 修正複驗 | 六項修正及共用草稿過期保護已通過功能驗收。改用 Email／密碼初始化後，桌面與手機重測 36 項通過。 |
| Chromium 完整 E2E | 首輪 108 項通過，7 個手機免登入零 Firebase 請求案例於修正 Auth 初始化後重測通過，1 個熱更新期間中斷的手機帳務案例在穩定版本重測通過。2 個預設略過的外部底圖案例已另行開啟並通過。 |
| Firefox／WebKit 代表性流程 | 首輪穩定傳輸設定下 34 項通過。待匯入面板取得初始焦點後重測，桌面與手機 WebKit 匯入重送均通過。手機 WebKit 的雙工作階段行程測試在獨立重測中通過。 |
| Production Build、Release Check | 本機通過。正式目標為 `spa01-4f7cbdfb02`；QA 使用 `tripsync-qa-20261202` 的獨立設定。 |

完整 E2E 包含設有取消的桌面拖曳、鍵盤排序、手機模擬觸控、跨日交易、斷線後保稿、重新連線、匯入回應遺失、角色變更與資料更新。Firefox 與 WebKit 使用同一組可攜流程，檢查六項修正、行程、離線、匯入恢復與響應式操作。GitHub Actions 對提交版本執行完整 Rules、Chromium 與跨瀏覽器檢查。

初次完整測試在手機 Chromium 發現 Auth 預設載入第三方登入 iframe，已改用 Email／密碼所需的初始化，保留原有儲存順序及登入工作階段。測試仍要求免登入示範與訪客零 Firebase 請求。

跨瀏覽器測試的本機 Firestore Emulator 使用 [Firebase SDK 長輪詢選項](https://firebase.google.com/docs/reference/js/firestore.firestoresettings)，處理 Windows 測試環境的 WebKit 串流等待。正式與 QA 建置採 SDK 預設傳輸。

## 交付與回復

- 正式站 [TripSync](https://spa01-4f7cbdfb02.web.app) 與 [獨立 QA](https://tripsync-qa-20261202.web.app) 均已核對帳單未連結及 Email／密碼設定。
- 發布時同步更新已測試的 Firestore Rules 與 Hosting。索引內容未變更。
- 正式發布前版本為 Hosting `c9f8cf6f90f9f0e8`、Ruleset `cc19b427-ab47-4256-888f-615c658b6c84`。QA 發布前版本為 Hosting `096ed0358b925be0`、Ruleset `cbdb07b2-8ad4-422a-99d9-65a9175bae59`。必要時回復須核對同一 Firebase 專案並一併回復相容的 Rules。
- 精確的 Git SHA、CI、部署版本與 Smoke Test 結果記於 [v1.0.0 發布](https://github.com/yyyunx/SPA01/releases/tag/v1.0.0)，以實際建立與上線時的紀錄為準。

Safari 使用 WebKit 引擎與 iPhone 裝置模擬覆蓋。macOS Safari、實體手機、正式重設信件投遞及真人可用性研究沒有本次實測。專案根目錄未有 LICENSE，保留原有 `package.json` 的 `ISC` 欄位，由權利人確認授權條款。
