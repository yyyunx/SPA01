# 人工驗收與發布

> 2026-12-03 使用者已變更發布範圍：下列原生相容性移為 [#35 上線後追蹤](https://github.com/yyyunx/SPA01/issues/35)，不再阻擋 T24–T32 交付；未驗證仍不標示通過。以下原本阻擋敘述保留作歷史，現行狀態以 [正式交付紀錄](../PRODUCTION_RELEASE.md) 為準。

已取得使用者「必要驗收及安全性檢查通過後」的正式部署授權。以下原生操作尚未通過；T24–T26、T29 保持開啟，連帶 T30→T31→T32 不提前結案或正式發布。

| Ticket | 最後必要人工操作 | 核對結果 |
| --- | --- | --- |
| T24 #26 | 手機開啟已儲存行程預覽，確認後交給 LINE，選聊天並檢查實際文字。 | 日期／時間／景點與預覽一致，沒有私人備註、Email、邀請資料；取消不誤報送出。 |
| T25 #27 | 將實際匯出的多頁 PDF 以手機及桌面原生閱讀器開啟，可離線閱讀。 | 繁中、長地址、日期／時間與首末頁完整。現有範例見 `docs/validation/t25-t26-t28/pdf-*-page.png`，圖片不是原生閱讀器驗收結果。 |
| T26 #28 | 將實際 ICS 分別匯入 Google Calendar、Apple Calendar；核對跨日與旅程時區，再次匯入。 | 日期／時段／項目符合預覽；記錄各日曆重匯行為，不假定穩定 UID 就保證日曆去重。 |
| T29 #31 | 兩個真實帳號部分還款確認後，當事人開啟單筆建議，經系統分享選 LINE，核對訊息；第三位旅伴不可使用此分享入口。 | 只有最新剩餘方向、必要暱稱、幣別、金額及建議標籤；複製備援可用，沒有其他私人帳務。 |

系統分享需支援 Web Share 的安全來源（HTTPS 或受信任本機來源）。自動化測試使用本機 Emulator；不能冒充上述原生操作。回填每列的裝置／應用版本及實際結果即可，不需重做所有功能。正式站發布後，T32 另做真實 Google／Email 登入、深層連結與私人主流程 smoke，不用 Emulator 結果代替。

## 已備妥的部署設定

- 專案 ID、Hosting site：`spa01-4f7cbdfb02`，Firebase API 已核對 ACTIVE 及既有 default site。
- Cloud Billing 唯讀 GET 回覆 `billingEnabled: false`；未變更方案或啟用 API。發布當下再確認仍維持 Spark。
- `firebase.json`：`dist`、SPA rewrite、正式 `firestore.rules`／索引及基本安全回應標頭。
- 已唯讀核對目前線上 Rules：仍為舊版 deny-all（`allow read, write: if false`），不是本機 TripSync Rules。現有資料庫未開放；正式發布時必須同步發佈已驗收 Rules，不能只部署 Hosting。版本與 SHA 見 `live-rules.json`。
- `.env.local` 不追蹤；Vite 只可保存公開 Firebase Web SDK 設定，絕不可放私鑰。

## 通過人工驗收後的發布與回復

1. 回填驗收及解除正式相依阻擋；確認 Git 工作目錄、已驗收 Commit 與測試證據。若程式未改動，不重跑無關測試。
2. `npm run build`、`npm run release:check`；確認專案及 Rules SHA256。記錄 Hosting Console 當前 release/version、時間及已發布 Rules 版本作回復依據。
3. `npx firebase deploy --project spa01-4f7cbdfb02 --only firestore:rules,firestore:indexes,hosting --non-interactive`。不部署 Functions，不修改方案或放寬 Rules。
4. 核對新 Hosting release 及正式 Rules，從 `https://spa01-4f7cbdfb02.web.app` 實測首頁、深層路由、登入、私人旅程與雙帳號主流程。正式帳號與示範內容隔離。
5. 問題發生時，Hosting Console 選前一個已驗收 release 回復。Rules 不隨 Hosting 回退；應從已驗收 Git 版本取回 Rules、核對差異後單獨部署，保留新舊版本證據，不重設資料庫。

上列網址是既有 Hosting 目標，並非本輪已上線的 TripSync 版本。正式部署與部署後 smoke 尚未執行。
