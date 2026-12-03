> 歷史發布紀錄：現行純網頁版見 [WEB_ONLY_RELEASE.md](WEB_ONLY_RELEASE.md)。以下保留當時範圍與測試結果。

# 正式交付與驗收範圍調整（2026-12-03）

使用者明確授權發布至 `spa01-4f7cbdfb02`，並同意把**非安全性、非核心功能的原生應用相容性**改為上線後追蹤，不再阻擋發布。安全、正確性與核心操作仍為必要發布條件；不得把未驗證項目標示通過。

原生 LINE、原生 PDF 閱讀器、Google／Apple Calendar 的實際相容性統一保留在 [#35](https://github.com/yyyunx/SPA01/issues/35)。既有 PDF 繁中渲染、ICS 內容／時區／UID、分享白名單、權限及備援測試證據沿用。Windows 原生操作因 Computer Use 無法可靠判定目前網址而中止；未繞過保護、未取得原生通過結果。

程式版本沿用 `eb262b8`。保留唯一的五人、三天兩夜、40 景點／55 票／18 消費台南示範，所有結果仍由原有演算法計算。正式設定與 QA `tripsync-qa-20261202` 完全分離，不遷移 QA 帳號或資料；QA 保留。正式 Build 與產物敏感資訊檢查重做，其餘沿用 `final/RESULTS.md`、`final/REVIEW.md` 及 `flagship-demo.md` 的既有證據，不重跑完整回歸或重複審查。

發布前已核對正式 Email/Password、Google、授權網域及 Firestore 免費層，Cloud Billing `billingEnabled: false`。只發布已驗證 Rules、索引及 Hosting，不改方案、啟用付費服務、刪除或重設資料。

## 發布結果

- 正式網址：https://spa01-4f7cbdfb02.web.app ，程式內容為 `eb262b8`，交付文件另隨本次 Commit 保存。
- Hosting version：`3ceda9728ec9cf2e`；release：`1796235957061000`。
- Ruleset：`499ca99b-ec6d-4df7-b35a-79a579722ce3`；SHA256 `e53aed056cbe52548a5e9b44a5d402b8dc272047300607f3498498cf5fc3af22`，與既有測試通過的 Rules 完全一致；`tripMembers` 索引已 READY。
- 發布前後 Cloud Billing 均為 `billingEnabled: false`，Firestore free tier；沒有搬移 QA 資料、刪除資料或啟用付費服務。
- 最新 Production Build、產物敏感憑證檢查通過。既有完整及局部測試沿用，沒有重跑完整測試或重複 Code Review。

## 正式 Smoke 範圍

首頁、`/demo`、`/login`、`/trips` HTTPS 回應正常；正式示範 bundle 與本機 Production Build 雜湊一致，沒有 QA 專案識別。透過正式 Firebase SDK 完成 Email/Password 登入、建立明確標示的測試私人旅程、實際成員清單查詢、預算與支出保存及精確結算；匿名讀取私人旅程與帳務均遭拒絕。沒有以 Admin 權限寫入測試旅程或帳務來繞過 Rules。

Smoke 專用 Auth 帳號由 Admin 新建並設定驗證旗標，完成後已停用；測試旅程及 NT$1 的「非真實消費」記錄保留，未刪除或重設資料庫。沒有複製 QA 帳號。這是正式服務 API／發布資產 Smoke；UI 流程沿用 QA 證據，不冒充原生 Popup。CLI 的跨 OAuth client Google 憑證未被正式 Firebase 接受，因此該嘗試不算 Google 登入通過；Google 提供者與正式網域設定已核對，實際 Popup 與驗證信收件另列 #35。

## 版本及回復

這是本專案首次 live Hosting release，發布前沒有可回復的舊 Hosting release，不捏造前一版本。本次 version／release 為後續可回退錨點；後續版本可在 Hosting Console 選本次 release 回復。必要時可重新從 `eb262b8` 用正式 `.env.local` 建置及部署相同程式。需要緊急停止網站時可暫停正式 Hosting，保留資料及 QA，不刪除站點。

發布前 Ruleset 為 `6f3beccd-55d7-43b7-b1c9-4fea23798672`（deny-all），原文備份於 `production/previous-firestore.rules`。Rules 不隨 Hosting 回退；若必須回復舊 Rules，單獨核對及發布該備份，這會暫停私人功能但不刪資料。不能為維持可用性改為寬鬆規則。

可追溯證據見 `production/` 的 Build、preflight、發布回應、前後設定與 Smoke 結果。歷史驗收紀錄保留，不將舊的「未部署」或原生未驗證狀態改寫成已通過。
