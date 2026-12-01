# 整合驗收覆蓋

只對新增缺口補測，其餘使用既有可執行測試與本輪完整回歸。自動化覆蓋不等於原生人工或正式站驗收通過。

| 驗收 | 主要可執行證據 |
| --- | --- |
| AC01–02 登入、私人資料、邀請 | `session.spec.ts`、`invites.spec.ts`、`members.spec.ts`；Rules `profile`、`invites`、`members`、`trips`。Google 登入為 Auth Emulator，正式 OAuth 留部署後 smoke。 |
| AC03–04 景點、投票、硬限制 | `places.spec.ts`、`votes.spec.ts`、`smart-schedule.spec.ts`；Rules `places`、`votes`、`days`；單元 `greedy-schedule`、`manual-day`。 |
| AC05–06 可重現、四法與效能 | 單元 `local-search`、`baseline-comparison`；`local-search.spec.ts`、`schedule-performance.spec.ts`。 |
| AC07–08 版本、跨日、重連與替代操作 | `itinerary.spec.ts`、`itinerary-order.spec.ts`；Rules `days`、`cross-day`、`smart-schedule`。 |
| AC09–10 地圖、底圖故障、授權 | `itinerary-map.spec.ts`、`demo.spec.ts`、`finance.spec.ts`；成員、日程、帳務 Rules 負向測試。 |
| AC11–12 整數分帳與示範 | 單元 `expense`、`settlement`；`finance.spec.ts`、`demo.spec.ts`，包含雙帳號、虛構標示及離線／錯誤情境。 |
| AC13 公平性 | 單元 `fair-schedule`；`smart-schedule.spec.ts`。偏好評分參與插入及 Local Search，零票處理與真實滿意度區別沿用既有證據。 |
| AC14 多目標 | 單元 `compare-schedules`；`compare-schedules.spec.ts`，共用硬限制、去重、非支配及過期拒絕。 |
| AC15 六事件 | 單元 `rescue-plan`、`rescue-day`、`rescue-changes`、`rescue-resume`；`rescue.spec.ts`、`guest-rescue.spec.ts`。T19 既有 commit `0239540`／Issue #20 已留證據，未重做。 |
| AC16 原子安全套用 | Rules `rescue-apply`、`smart-schedule`；`rescue.spec.ts` 驗證雙人改票、過期預覽、版本與歷史。 |
| AC17 訪客雙模式 | `demo.spec.ts`、`guest.spec.ts`、`guest-rescue.spec.ts`、`guest-recovery.spec.ts`；Rules 拒絕匿名正式資料。 |
| AC18 私人匯入 | `guest-import.spec.ts`、`guest-import-selection.spec.ts`；Rules `guest-import`，包含重送、帳號切換、並行與原稿保留。 |
| AC19 批次與 Maps | 單元 `place-import`、`maps-import`；`place-import.spec.ts`、`maps-import.spec.ts`；Rules `place-import`，含多人容量。 |
| AC20 分享／匯出 | `itinerary-share.spec.ts`、`itinerary-export.spec.ts`、`repayment.spec.ts`；Rules `itinerary-share`、`transfer-share`；單元 PDF／ICS。**原生人工仍待驗收。** |
| AC21 預算與還款 | 單元 `personal-budget`、`repayment`、`settlement`、`expense`；Rules `personal-budget`、`repayment`、`finance-ledger`；`personal-budget.spec.ts`、`repayment.spec.ts`。 |
| AC22 整合、效能與交付 | 本輪完整單元／Rules／桌面及 Pixel 7 Chromium；`product-performance.spec.ts` 補 20 候選＋4 固定活動的三預設及救援 p95。正式 Build、Hosting Emulator 及 release preflight。**實機與正式部署另記，尚未完成。** |

檔名分別位於 `tests/e2e`、`tests/rules`、`tests/unit`。所有效能原始樣本、環境與是否達標保存於本目錄；手機數據為 Pixel 7 模擬及 4 倍 CPU 節流，非實機效能保證。
