# T16 一鍵虛構台南旅程與整合驗收

對應 Issue #17、F12–F15、使用者故事 35–38、AC12。這是 T16 的驗收，未代表 T21 以後的全部期末功能已交付，也未正式部署。

## 可操作範圍與隔離

首頁一鍵進入 `/demo`，三位旅伴、票數、固定午餐、支出與停留設定明確標示虛構。五個初始收藏及可另外收藏的四草景點使用現有臺南市政府來源座標，營業時間維持待確認。可切換虛構旅伴投票、預覽三目標與公平性、查看四法和前後比較、套用、管理第二天、手動交通與固定活動、記帳與核對預算和整數分攤。

本機 IndexedDB `tripsync-fictional-demo-v1` 與私人資料分開；公開流程不初始化 Auth／Firestore。瀏覽器測試監看整個 context 的網路請求，全部示範案例均不得呼叫 Auth／Firestore。資料庫交易核對遞增 revision 與樣本 instanceId；重設換新識別，所以舊分頁即使版本仍為 1 也不得套用。格式損壞不覆寫，儲存遭拒絕顯示錯誤，僅確認重設才取代虛構樣本。本機保護不代表雲端授權或跨裝置同步。

`ItineraryEditorFields`、排程器、`ScheduleComparison`、前後比較、智慧草稿摘要、`ExpenseEditor`、`FinanceSummary` 及整數結算均共用既有能力。私人工作區原本的 SDK、Rules 與原子版本驗證保留。已登入頁首改顯示私人旅程與帳號入口，公開首頁與示範保持零登入呼叫。

## TDD 證據

- 第一個樣本公開介面單元測試先因模組不存在失敗，再以真實排程／結算取得可行方案及 `270000` 最小單位總額、`330000` 剩餘預算。
- 首頁入口、示範智慧排程、財務摘要、確認重設及景點搜尋各先由新增 Playwright 驗收抓到缺漏，逐切片實作。
- 新增持久資料驗證時先因解碼模組不存在失敗；私人模式、外部角色、重複票、假來源 URL、非法座標與非整數款項均拒絕。
- 儲存權限拒絕案例先顯示原生英文錯誤，改為可讀中文並保留重試，不提供假保存。
- 已登入導覽先因找不到「我的旅程」失敗，再接上實際 Auth 工作階段。
- 實際畫面檢查發現選中分頁被 hover 規則覆成淺底白字。新增對比測試先得到 `1.1038531176385757`，低於 `4.5`；修正選中狀態樣式後桌面／手機通過。標準依據為 [W3C WCAG 2.2 對比最低要求](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html)，沒有據此宣稱已全面取得 WCAG 認證。
- 首次 CI 另測到背景色過場中的短暫對比 `3.4545979922722023`，原門檻仍為 `4.5`。因此選中分頁停用背景色過場，避免字色已變白而背景尚未變深；沒有放寬預期或用等待掩蓋中間狀態。

## 驗證結果

| 驗證 | 實測結果 |
|---|---|
| Type Check、Lint、Production Build | 通過 |
| 單元測試 | 80 項通過 |
| Auth／Firestore Emulator | 57 項通過；正式 Rules 未放寬 |
| 全套桌面／Pixel 7 Chromium | 62 項通過，包含實際底圖、雙帳號協作、失權、交易衝突及全部示範流程 |
| 最終分頁對比修正後示範回歸 | 桌面／手機 12 項通過 |
| CI 發現色彩過場後重驗 | 移除選中分頁過場；桌面／手機各連續五次，共 10 項通過，門檻不變 |
| Hosting Emulator／Production Build | 首頁與 `/demo` rewrite 一致；桌面手機走預覽、套用及帳務；零 Auth／Firestore 請求、零 pageerror、無全頁水平溢出 |
| 圖像 QA | 檢視桌面手機的首頁、虛構說明、時間軸、方案比較與帳務表格；手機帳務表可橫向閱讀 |
| code-review | 獨立 Spec 與 Standards 兩軸均無待修問題 |

重現 `npm run build` 後執行：

```sh
npx firebase emulators:exec --only hosting --project demo-tripsync "node scripts/verify-demo-hosting.mjs"
```

原始 Hosting 結果保存在 [hosting-emulator.json](hosting-emulator.json)。腳本產生本機 `.scratch/t16-hosting/` 截圖與結果；這是 Emulator，不是正式 Hosting 部署。Pixel 7 為瀏覽器模擬，不能冒充實機。

## 安全與交付限制

`.env.local` 已確認被 Git 忽略且未追蹤；本次掃描已追蹤的 `src`、`public`、`scripts`、`.github` 未命中私鑰特徵。維持 Spark，未更改付費方案或部署。

[正式執行依賴 npm audit](production-audit.json) 為 0 已知漏洞。[全依賴 audit](dependency-audit.json) 有 14 個 moderate、0 high／critical，源自 firebase-tools 開發工具鏈。npm 的強制建議會降至舊版 CLI，未採用；相容修補與剩餘限制已回填既有 [T31 #33](https://github.com/yyyunx/SPA01/issues/33)，不能把這份報告解讀為全部依賴零漏洞。這不取代正式部署時的雲端設定及最終整合驗收。
