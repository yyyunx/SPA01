# 評估方法與邊界

2026-12-09，main `03424bf704ce21cf8308074e4696378b69cfc854`。已讀最新README、Spec目前範圍、純網頁交付與UI優化紀錄；既有通過證據只作背景，不視為本次啟發式評估通過。

使用 [brianciou/heuristic-evaluation](https://github.com/brianciou/heuristic-evaluation) Skill 的任務導向、逐原則檢查、正反例紀錄、影響及修正建議流程。老師要求優先：本報告使用 Nielsen 十原則與 0–4 整數，Markdown 表格依嚴重度排序，不套用 Skill 預設英文字級與按任務排序的 Excel 合併器，以免合併丟失個別問題及三輪證據。

這是 AI 專家模擬檢視，不是真實人類使用者研究。新手、熟手、擁有者及一般旅伴是分析視角，不是招募的受試者。沒有以舊 CI、原始碼閱讀、seed資料或任務計畫冒充本次實測。

隔離：Vite DEV 僅在 VITE_USE_FIREBASE_EMULATORS=true 下連接 demo-tripsync；Auth9099、Firestore8080。各輪使用不同來源5173/5174/5175以隔離登入與本機儲存。所有帳號採example.test；不開啟正式私人資料、不部署、不修改產品或Rules。只對已有工具安全機制允許的操作進行評估，失敗或中斷保留原始限制。

嚴重度依使用者定義：0不是問題；1外觀；2輕微；3嚴重、優先；4災難性、上線前必修。分級考慮任務阻礙、可恢復性、重複遇到的可能性與影響範圍；非實際使用者頻率統計。未驗證不評為0；未發現S4不等同證明不存在S4。

三輪規劃：R1新手／熟手公共Demo與訪客；R2擁有者／旅伴私人規劃；R3新手／熟手／擁有者／旅伴財務、權限與錯誤。最初各代理的CUA空inventory、原生視窗長逾時以及IAB操作逾時，明確記為工具限制，不能當成TripSync Bug。恢復後改為串行UI操作。各輪原始狀態與完成程度以round*.json/md為準；計畫不算已完成輪次。

正式依據：[Nielsen十原則](https://www.nngroup.com/articles/ten-usability-heuristics/)、[0–4嚴重度](https://www.nngroup.com/articles/how-to-rate-the-severity-of-usability-problems/)。

完成時補註：三輪UI由同一主操作者串行執行，三名代理各自獨立評讀證據，未達三名獨立瀏覽器操作者完整走查。各報告保留未驗證清單與嚴重度分歧；不得將此報告包裝為完整人類測試或全部流程驗收通過。手機設定375的截圖影像寬360，平板設定768的影像寬752，寬度不同不冒稱實機尺寸。
