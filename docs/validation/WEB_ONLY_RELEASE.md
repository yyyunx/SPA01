# 純網頁版發布（2026-12-03）

使用者明確授權移除 LINE 行程與分帳分享、PDF、ICS、Google 登入及強制 Email 驗證，並同步部署 QA 與正式站。#35 按產品範圍取消、不再需要驗收結案；原生未驗證事項不標通過。舊規格、ADR 與原測試證據保留為歷史。

保留 Email／密碼註冊、登入、重設；原 Google 使用者從「忘記密碼？」寄送至原信箱，設定密碼後保持原 UID 及私人資料。沒有解除既有 provider link、搬移 QA 資料、刪除帳號或旅程。Email 字串不作授權；192-bit 一次性邀請、七天期限、撤銷、成員角色及原子兌換保持原機制。

## 必要驗證

- Red：原 Rules 拒絕未驗證 Email 本人寫入，新增規格測試確實失敗（1 failed／3 passed），再修改 Rules。
- Green：9 個相關 Rules 檔案共 52 測試通過，含未驗證密碼帳號、其他 UID／同 Email 非成員、未登入／匿名拒絕、角色、並行邀請、帳務、還款、訪客匯入及救援原子更新。
- 單元：profile、demo-trip、repayment 共 8 項通過；其餘未變更演算法沿用既有證據，不重跑完整測試。
- 瀏覽器：桌面與手機的註冊即用、重設密碼、舊 Google 帳號轉換 UID／私人資料保留、重設碼不可重用、部分還款／確認共 8 案例通過；邀請手機通過。桌面邀請首次因冷啟動儲存超過五秒逾時，單獨重測將該首次儲存等待設為十五秒、總測試六十秒後通過（25.6 秒），未修改功能斷言。共 10 個不同案例通過，未將最初失敗隱藏。
- Type Check、Lint、正式 Build、隔離 QA Build、release:check 通過。移除兩項 PDF 依賴與約 7 MB 專用字型。
- 部署後兩站首頁、登入、示範、旅程 SPA 路由均 HTTP 200，Rules hash 與目前來源相同；Google disabled、密碼 enabled、單 Email 一帳號，billingEnabled=false。
- 正式服務 API Smoke：專用未驗證密碼帳號登入、私人旅程建立／讀取、帳務計算、未登入拒絕、正式示範資產 hash 通過；專用測試帳號結束已停用，不刪測試資料。不宣稱真實信件送達已驗證。
- 正式站 Computer Use：登入頁僅有 Email／密碼與重設，原帳號轉換說明可見；台南三天兩夜、五位虛構旅伴、40 個有來源景點及每日編排正常載入。未重新測量已通過的排程效能。

## 發布版本

| 專案 | Hosting version | Ruleset |
|---|---|---|
| tripsync-qa-20261202 | 4f908a831ac3db91 | cbdb07b2-8ad4-422a-99d9-65a9175bae59 |
| spa01-4f7cbdfb02 | 97b71b2b3e3f2d46 | cc19b427-ab47-4256-888f-615c658b6c84 |

[發布前版本](web-only/before.json)、[發布後與連線檢查](web-only/after.json)、[正式 API Smoke](web-only/production-smoke.json)。Rules 的 LF 正規化 SHA256：`462806353b0e448138f8643cf13ed1e6db606c1649ab5ca3245c622965c3aac9`。兩站持續 Spark，未啟用付費服務，QA 與正式資料保持隔離。索引未改動。

## 回復

Hosting Console 的 Release history 可選 before.json 對應版本 Roll back；規則同步還原上一個 Git 版本，並核對 before.json 中 Ruleset。舊版 UI 依賴 Google／驗證信，回復時須配對先前 Auth provider 設定，不單獨回復 UI 或放寬 Rules。既有帳號／資料不需搬移或重設。前一版完整來源為 `001c71a2ab3efb657c1b829df72c6d182b151849`。
