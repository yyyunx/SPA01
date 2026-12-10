# 高雄 Flagship Demo 驗收

從首頁點「一鍵體驗完整高雄旅程」，或直達 `/demo`。此版本只提供一組「高雄港都三天兩夜好友之旅」，日期為虛構場景。旅程內有 40 個具來源的候選、5 位虛構中山大學生、55 票、5 個必去點、NT$12,500 團體預算、5 種個人預算與 18 筆虛構支出。以既有整數分帳運算得到支出 NT$11,070、剩餘 NT$1,430。帳務包含一筆已確認的部分還款、一筆待確認的還款及一位餘額為零的旅伴。

| 日期 | 展示重點 |
| --- | --- |
| 第一天 | 哈瑪星、駁二、鹽埕與愛河灣夜景。比較三種取向的草稿與四法基準，核對偏好滿足率、交通及時間軸前後差異後再套用。 |
| 第二天 | 已完成中山大學校園散步，12:00 有固定午餐。開啟「行程救援」，選「突然下雨」、勾選「西子灣風景區」，預覽室內備案再套用。臨時休館可指定領事館。延誤、提前結束、取消與交通增加沿用相同救援器。 |
| 第三天 | 在旗津老街集合後步行至燈塔、砲台及海岸。從「旅費分帳」切換虛構收款人確認還款，切到已結清旅伴可核對餘額。 |

## 資料及授權

- 40 筆資料的名稱、地址、經緯度及原始連結見 [景點資料](../../../src/demo/flagship-places.json)。大多數使用交通部觀光署景點資料與高雄旅遊網，資料編號列在景點備註。七個場址有可轉成每週時段的資訊，其餘顯示「待確認」。開放時間、公休日、個別商店及臨時管制仍以原始來源為準。範圍型景點如海岸或商圈使用入口、道路或地區地址。 [交通部觀光署景點資料集](https://data.gov.tw/dataset/7777) · [政府資料開放授權條款](https://data.gov.tw/license) · [高雄旅遊網](https://khh.travel/zh-tw/)
- 中山大學以校方通訊地址及可交叉核對的校園定位點呈現。鹽埕第一公有市場採建物在 OpenStreetMap 的地址及位置，圖資採 ODbL。 [中山大學](https://oga.nsysu.edu.tw/p/404-1005-330051.php?Lang=zh-tw) · [校園定位參考](https://zh.wikipedia.org/wiki/%E5%9C%8B%E7%AB%8B%E4%B8%AD%E5%B1%B1%E5%A4%A7%E5%AD%B8) · [市場圖資](https://www.openstreetmap.org/way/217313489) · [OpenStreetMap 版權](https://www.openstreetmap.org/copyright)
- 首頁西子灣照片由 Tze Chiang Hao 拍攝。網站將原圖轉為 WebP，依版面裁切，衍生照片維持 CC BY-SA 4.0。首頁提供署名及原圖連結。 [Wikimedia Commons 原圖](https://commons.wikimedia.org/wiki/File:The_Sunset_in_National_Sun_Yat-sen_University.jpg) · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)
- Google Maps 使用共用網址產生器，以名稱加地址搜尋。座標定位另列備援。瀏覽器開啟蓮池潭及高雄燈塔連結後可見對應的地點名稱；駁二搜尋結果清單的首筆為「駁二藝術特區」，頁面有大勇路 1 號。 [外部連結驗收](evidence/google-maps.json)排程、分帳、救援及三方案的差異由原有模組運算。每次排程或救援選擇最多 20 個候選。

## 持久化與離線

高雄儲存在 `tripsync-fictional-demo-v3`。舊台南 v1／v2 的 IndexedDB 原樣保留；曾操作舊版的瀏覽器會看到版本提示及下載舊資料的按鈕。JSON 備份供保存，現行示範頁只編輯高雄旅程。確認重設只影響 v3。舊分頁提交會核對資料實例及修訂版。Guest 分頁儲存與私人 Firebase 資料仍各自隔離。

新版 Service Worker 預快取首頁照片、App Shell 及本機程式資產。離線重開高雄示範可搜尋、排程及救援。外部底圖需要網路，時間軸與收藏仍可操作。站內更新機制依既有流程提示更新及等待草稿保存。以同一個 Chromium 網站來源啟動舊台南建置，先投一票再更新 Service Worker，下載內容與原始 v2 資料完全相等，離線重開後 v3 仍有 40 筆高雄候選。 [實際升級證據](evidence/pwa-upgrade.json)保留 [舊示範 PWA 驗收](../pwa/REPORT.md) 及當時的原始截圖。

## 測試簿

| 驗收內容 | 自動化證據 |
| --- | --- |
| 40 筆景點、三日可保存、五角色 55 票、五個人預算與分帳 | [Demo 單元測試](../../../tests/unit/demo-trip.test.ts) 核對地址、座標、來源、固定午餐及整數帳款。 |
| 三取向與四法、投票與手動編排、分帳、還款、重設 | [Demo 瀏覽器案例](../../../tests/e2e/demo.spec.ts) 逐步操作及重新整理，並攔截意外的 Firebase 呼叫。 |
| 六種救援、雨天室內備案及保護午餐 | 單元逐事件產生草稿並驗證可套用。Chromium、Firefox 與 WebKit 實際走西子灣雨天預覽及套用。 |
| 離線及新版資產 | [PWA 瀏覽器案例](../../../tests/pwa/pwa.spec.ts) 驗證 Service Worker、版本替換、資產清理、離線搜尋與救援、私人路由邊界。 |
| 小螢幕及入口 | [介面案例](../../../tests/e2e/ui-polish.spec.ts) 驗證各寬度與鍵盤展開候選，窄畫面可切換清單及地圖。 |

變更初期的 CI 發現第二天的雨勢結束時間覆蓋延誤預設，造成延誤無法預覽。分開兩種事件的時間後，保留原 HE-05／HE-06 斷言，另驗證延誤為 11:00、雨勢至 19:00。最終 CI 通過型別、Lint、120 個單元測試、78 個 Firestore Rules 測試、124 個 Chromium 測試、69 個 Firefox／WebKit 測試、4 個 PWA 測試及正式建置。Chromium 的 2 個跳過是需額外開啟的外部底圖案例，已另以桌面及行動模擬尺寸驗證實際 40 個底圖標記及駁二詳情。 [初次 CI](https://github.com/yyyunx/SPA01/actions/runs/48623613757) · [通過的 CI](https://github.com/yyyunx/SPA01/actions/runs/48626150414)

| 原則 | 本次高雄流程證據 |
| --- | --- |
| H1 系統狀態可見 | 開啟、寫入、完成、讀取失敗與離線各有狀態，重讀可核對變更。 |
| H2 貼近真實世界 | 使用在地景點名稱、台灣時間及 TWD；虛構人員、行程與金額有明示。 |
| H3 使用者能掌控 | 草稿先預覽、可關閉；重設須確認；舊版可以下載備份。 |
| H4 一致性與標準 | 沿用主要入口、地圖清單切換、旅伴選擇、排程與分帳元件。 |
| H5 預防錯誤 | 20 候選上限、必去與固定活動、版本拒絕及既有整數分帳檢查持續有效。 |
| H6 辨識優於回想 | 卡片提供地址、場域、營業時段與來源；未能核對時可辨識為待確認。 |
| H7 彈性與效率 | 首頁一鍵進入，熟手可搜尋、切角色與切換日期，鍵盤可展開候選。 |
| H8 美觀簡約 | 首頁焦點為一鍵體驗，手機景點畫面可分開查看清單與地圖。 |
| H9 協助修復錯誤 | 儲存失敗可重新讀取；底圖失效時保留清單；離線服務範圍明示。 |
| H10 說明與文件 | 三天各有現場提示，包含西子灣勾選方式及第三天還款操作。 |

此次沿用已安裝的 heuristic-evaluation 及 UI UX Pro Max 指引，核對虛構資訊、主要操作、資料回饋、離線狀態與行動版點按。此為瀏覽器與模擬視窗驗收，沒有實體手機或真人使用者研究。 [Skill 來源與版本](../grading-audit/REPORT.md#skill-來源與實際使用)

## 畫面證據

- [320–1440 px 走查結果](evidence/browser-audit.json)
- [桌面首頁](evidence/1440-home.jpg) · [390 px 首頁](evidence/390-home.jpg) · [三方案](evidence/1440-comparison.jpg) · [高雄港區地圖](evidence/1440-map.jpg)
- [西子灣雨天救援](evidence/390-rain.jpg) · [旗津時間軸](evidence/390-cijin.jpg) · [旅費分帳](evidence/390-finance.jpg)

## 2026-12-11 發布紀錄

發布程式版本 `c6e72d6a89eaf09a566054a3502ca8060845c541`。完整 CI 通過後，先發布 QA 並做煙霧測試，再發布正式網站。兩站核對前端資產雜湊、環境隔離、示範入口、三方案、線上登入入口、離線示範、離線訪客及私人路由的連線邊界。部署範圍為 Firebase Hosting，兩站查核無帳單連結及 Firestore Rules 雜湊相符。 [煙霧測試紀錄](evidence/hosting.json) · [QA 離線 320 px](evidence/320-qa-offline.png)

| 環境 | Hosting 版本 | 前一個可回復版本 |
| --- | --- | --- |
| [QA](https://tripsync-qa-20261202.web.app/demo) | `97eafb1ff5e57988` | `f3cabe4add56d02d` |
| [正式](https://spa01-4f7cbdfb02.web.app/demo) | `2d4f9e20075fd268` | `2fe7623d3b02809f` |
