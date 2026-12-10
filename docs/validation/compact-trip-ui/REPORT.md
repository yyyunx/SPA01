# TripSync 旅程介面精簡驗收

本次依 UI UX Pro Max 的標題換行、觸控尺寸與焦點順序檢查版面與操作，並使用 Heuristic Evaluation 的 Nielsen H6、H8、H10，從初次進入與回訪編排兩種操作情境走查首頁、旗艦示範、訪客旅程及私人旅程。 [Skill 來源與版本](../grading-audit/REPORT.md#skill-來源與實際使用)

| 問題 | 原則與嚴重度 | 調整與複評 |
| --- | --- | --- |
| 首頁與示範前段的標語與解說延後主要操作 | H8，2 | 首頁保留用途、兩個旅程入口與西子灣照片。示範以旅程標題、日期及操作為主，移除宣傳式開頭與每日情境段落。 |
| 候選選項與主要排程操作分離，泛用標題難以辨認當天路線 | H6，2 | 「智慧排程」旁顯示候選數，鍵盤可展開候選。日期可辨識具體路線，已開啟的地圖於桌面與時間軸並排，窄畫面上下順讀。 |
| 說明與重設同時占據主畫面 | H10、H8，2 | 「虛構示範・免登入」維持可見，瀏覽器保存限制、虛構資料與私人協作放在「示範說明」。重設仍須確認，候選解說與資料存取放在方案結果。 |
| 訪客與私人頁頂部重複顯示說明和空封面 | H8，1 | 訪客保留分頁保存限制及登入匯入入口。私人旅程保留身份、角色、時區及管理操作，有上傳封面才顯示。 |

Chromium 走查使用 390、768、1440 CSS px。各模式無整頁水平溢出，示範可鍵盤展開說明，三種寬度都開啟了實際地圖並核對五個停靠點。私人旅程用本機 Firebase Emulator 建立，手機和平板為瀏覽器模擬。 [調整前量測](evidence/before.json) · [調整後量測](evidence/after.json)

| 寬度 | 智慧排程距頁頂 | 地圖入口距頁頂 | 時間軸距頁頂 |
| --- | ---: | ---: | ---: |
| 390 px | 1240 → 433 px | 1496 → 541 px | 1540 → 585 px |
| 768 px | 1013 → 419 px | 1243 → 472 px | 1287 → 516 px |
| 1440 px | 1013 → 390 px | 1222 → 444 px | 1266 → 488 px |

## 截圖

| 寬度 | 首頁 | 示範 | 訪客 | 私人旅程 |
| --- | --- | --- | --- | --- |
| 390 px | [前](evidence/before-390-home.jpg) · [後](evidence/after-390-home.jpg) | [前](evidence/before-390-demo.jpg) · [後](evidence/after-390-demo.jpg) | [前](evidence/before-390-guest.jpg) · [後](evidence/after-390-guest.jpg) | [前](evidence/before-390-private.jpg) · [後](evidence/after-390-private.jpg) |
| 768 px | [前](evidence/before-768-home.jpg) · [後](evidence/after-768-home.jpg) | [前](evidence/before-768-demo.jpg) · [後](evidence/after-768-demo.jpg) | [前](evidence/before-768-guest.jpg) · [後](evidence/after-768-guest.jpg) | [前](evidence/before-768-private.jpg) · [後](evidence/after-768-private.jpg) |
| 1440 px | [前](evidence/before-1440-home.jpg) · [後](evidence/after-1440-home.jpg) | [前](evidence/before-1440-demo.jpg) · [後](evidence/after-1440-demo.jpg) | [前](evidence/before-1440-guest.jpg) · [後](evidence/after-1440-guest.jpg) | [前](evidence/before-1440-private.jpg) · [後](evidence/after-1440-private.jpg) |

[桌面開啟地圖後的雙欄畫面](evidence/after-1440-demo-map.jpg)

## 2026-12-11 發布

GitHub Actions 通過型別、Lint、120 個單元測試、78 個 Firestore Rules 測試、124 個 Chromium 案例、69 個 Firefox／WebKit 案例、4 個 PWA 案例與正式建置。CI 的 2 個外部地圖案例依既有設定跳過，另以實際底圖操作補足本次畫面走查。 [GitHub Actions](https://github.com/yyyunx/SPA01/actions/runs/48634322421)

發布程式版本 `0c69b9c4fa045339eaba81a69a45ba4167ffe6a1`。QA 與正式環境均驗證首頁入口、示範說明、地圖入口、排程、登入入口及 PWA 離線邊界。Firebase 維持 Spark，發布範圍為 Hosting。 [部署版本、前版及煙霧測試](evidence/hosting.json)
