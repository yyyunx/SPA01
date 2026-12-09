# TripSync 修正後啟發式評估

日期為 2026-12-09（Asia/Taipei）。修正前版本為 `03424bf704ce21cf8308074e4696378b69cfc854`。保存原始報告、嚴重度、評讀分歧及當時的證據。此次重新走查使用 Playwright 實際瀏覽器與 Firebase Emulator。測試帳號與行程為隔離資料。角色是 AI 專家評估視角，沒有招募人類受試者。[原始報告](REPORT.md)

原有 6 項問題中，嚴重度 3 有 1 項，嚴重度 2 有 5 項。Chromium 上的六項驗收流程均觀察到修正，複評為 0。新增嚴重度 3／4 的判定以本次實際覆蓋為限。

| 問題 | 原則 | 修正前 → 後 | 修正方式與檔案 | 驗收 | 修正前／後證據 |
| -- | -- | -- | -- | -- | -- |
| HE-01 同名旅伴 | H5、H6、H2 | 3 → 0 | `member-label.ts` 產生穩定的旅程限定顯示碼。旅程與投票頁顯示本人身分，`MemberPanel`、`ExpenseEditor`、`ExpensePanel`、`FinanceSummary`、`RepaymentPanel` 使用相同碼。授權、投票及帳務交易仍按 UID | 三個未填暱稱帳號，兩位「旅伴」可各自核對。可明確選擇付款、分攤、收款及降權對象。使用者畫面以暱稱和碼顯示 | [前](evidence/r3-10-duplicate-names.jpg) · [支出](re-evaluation-evidence/HE-01-expense.png) · [還款](re-evaluation-evidence/HE-01-repayment.png) · [成員](re-evaluation-evidence/HE-01-members.png) |
| HE-02 邀請核對 | H2、H5、H6 | 2 → 0 | `invite-store.ts` 同交易保存最小摘要，`InviteAccess.tsx` 顯示旅程、目的地、日期與擁有者。Rules 限定登入、有效連結、未用及未封存 | 受邀者能核對並返回；摘要精確欄位、匿名、查列、猜錯 token、變造及撤銷後讀取各有 Rules 檢查。舊邀請提示向發送者確認 | [前](evidence/r3-03-invite-preview.jpg) · [後](re-evaluation-evidence/HE-02.png) |
| HE-03 首頁登入狀態 | H1、H4、H7 | 2 → 0 | `App.tsx`、`SessionLinks.tsx` 公開與私人頁共用延遲載入的帳號導覽 | 回首頁可直達我的旅程，登出後顯示登入／註冊。示範的無登入操作維持獨立 | [前](evidence/r3-13-authenticated-home.jpg) · [後](re-evaluation-evidence/HE-03.png) |
| HE-04 角色說明 | H6、H10 | 2 → 0 | `InvitePanel.tsx`、`invite-store.ts` 在選單旁提供隨角色更換且可由輔助技術讀取的權限說明 | 連結產生前可核對編排、投票、帳務及擁有者專屬權限。角色矩陣維持原規則 | [前](evidence/r3-02-invite-role.jpg) · [後](re-evaluation-evidence/HE-04.png) |
| HE-05 手機草稿操作 | H7、H8、H6 | 2 → 0 | `ScheduleComparison.tsx`、`LocalSchedule.tsx`、`SmartSchedulePanel.tsx` 在選定方案內顯示尚未儲存及套用／關閉。未排入明細仍可展開 | 375×812 預覽可在少於一個畫面高度內從目前方案到套用，驗證關閉與套用。原有差異、比較與限制仍可讀取 | [前](evidence/r1-03-mobile-default-preview.jpg) · [後](re-evaluation-evidence/HE-05.png) |
| HE-06 救援分數 | H2、H10 | 2 → 0 | `RescueWorkspace.tsx` 說明行程變動分數的方向、權重來源、適用範圍與單位 | 同一事件的草稿可按分數比較，分數越低代表改動較少，與旅費分開。沿用數值與既有救援器 | [前畫面](re-evaluation-evidence/HE-06-before.png) · [原文字](evidence/r1-05-rescue-delay.txt) · [後](re-evaluation-evidence/HE-06.png) |

HE-06 額外的修正前截圖取自更新前正式站的公開虛構 Demo。修正後截圖由 Chromium 測試產生。六項均由 `tests/e2e/heuristic-fixes.spec.ts` 重新走查，安全摘要由 `tests/rules/invites.test.ts` 驗證，顯示碼由 `tests/unit/member-label.test.ts` 驗證。

## 十大原則複評

| 原則 | 驗收焦點 |
| -- | -- |
| H1 狀態可見 | 首頁確認帳號、實際登入導航、目前方案與未儲存狀態。 |
| H2 貼近使用者 | 旅伴暱稱配辨識碼、邀請旅程資料、救援分數明示改動及用途。 |
| H3 控制與自由 | 受邀可返回，方案可關閉或明確套用。 |
| H4 一致性 | 旅伴在不同工作區使用同一顯示碼，跨路由導覽反映同一登入狀態。 |
| H5 預防錯誤 | 付款與權限對象可分辨，加入前檢視摘要，草稿限制保留。 |
| H6 辨識 | 比對本人、費用對象、成員角色與已選方案。 |
| H7 效率 | 已登入可直接開啟我的旅程，套用動作靠近目前方案。 |
| H8 精簡 | 角色能力於選單旁顯示；完整說明及未排入明細可按需展開。 |
| H9 錯誤恢復 | 核對舊邀請提示，以及受限草稿、斷線草稿與重新連線的回歸流程。 |
| H10 說明 | 角色能力與變動分數提供就近說明。 |

## 回歸與交付紀錄

具體結果依 [本次驗收紀錄](../final/HEURISTIC_RELEASE.md)。Safari 相容性以 Playwright WebKit 的實際結果為準，macOS Safari、實體 iPhone／Android、真實人類評估與瀏覽器輔助技術實機測試另有覆蓋限制。若跨瀏覽器或正式發布檢查有阻斷，會在驗收紀錄保留實際狀態。
