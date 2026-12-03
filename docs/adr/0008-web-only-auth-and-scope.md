---
status: accepted
---

# 純網頁範圍與 UID 帳號安全（2026-12-03）

使用者明確授權撤回 LINE 行程／單筆分帳分享、PDF、ICS、Google 登入、強制驗證信及對應原生相容性驗收。ADR 0007 與 ADR 0004 的外部出口敘述成為歷史；其訪客隔離與其他 ADR 仍有效。不刪帳號、旅程或歷史驗收。#35 按不再需要驗收結案，不宣稱測試通過。

僅保留 Email／密碼及 Firebase 密碼重設。註冊不再要求 emailVerified；Rules 拒絕未登入及 Firebase anonymous 提供者，仍檢查 UID 所有權、有效成員、角色、欄位與交易不變條件。Email 不代表可信身分，不用相同 Email 讀取資料或加入旅程。

邀請沿用 crypto.getRandomValues 產生 24 bytes、七天、一次性、可撤銷 token。持有者仍須登入，角色取自擁有者的邀請文件；兌換、成員、證據及排程版本同筆原子更新。不要公開邀請連結；這是持有能力授權，不是已驗證 Email 邀請。

QA 與正式 Auth 關閉 google.com 提供者但不解除既有 provider link、不刪使用者、不重建 UID。原使用者經自己的原信箱完成 Firebase 密碼重設後設定密碼，登入同一 UID；不在前端按 Email 合併或指定其他 UID。啟用一個 Email 對應一個帳號及密碼登入，不使用匿名 Auth。不自動寄信，不儲存或顯示重設碼。轉換、重設碼不可重用、原 UID 與私人資料由 Auth／Firestore Emulator 驗證。

部署限定原有兩個 Spark 專案，資料完全隔離，不連帳單。保留前一 Hosting release 與 Ruleset，回復需一併配對 UI、Rules 與 Auth 設定，不單獨還原舊驗證信 UI。
