# SPA01 課程評分驗收

評估基準為 TripSync `main` 的 `00b54c3`，依課堂第 53 頁 H1–H10、RWD 及內容互動重新走查。使用 heuristic-evaluation 的虛擬專家流程，以新手角色從首頁、註冊及示範開始，再以熟手角色操作收藏、快捷鍵、跨日、批次匯入、成員權限及帳務。UI UX Pro Max 的拖曳替代、44 px 點按區、文字重排與表格建議用於比對畫面。另以 desktop-review 檢查拖曳事件清理、導覽狀態及 Rules 邊界。這是 AI 操作與自動化瀏覽器測試。既有 [v1.0 Heuristic Evaluation](../heuristic-evaluation/REPORT.md) 保留為歷史。

## Skill 來源與實際使用

| Skill | 實際讀取版本 | 對應成果 |
| --- | --- | --- |
| heuristic-evaluation（Owl-Listener） | 專案安裝於 `.agents/skills/heuristic-evaluation`。逐位新手、熟手走查及問題欄位與 0–4 分級，依 pinned `42241ae6e1f74a536a731923b4ea3ec24a3a6a43` 的 SKILL.md 複核現有證據。Git blob `81eee4ad7eb05152fd0a73fb6ff975356927e55f`。 [上游 SKILL.md](https://github.com/Owl-Listener/designer-skills/blob/42241ae6e1f74a536a731923b4ea3ec24a3a6a43/prototyping-testing/skills/heuristic-evaluation/SKILL.md) | H1–H10 矩陣、G01–G06 的重現、分級、建議、修正與複評；成果以本次指定的 Markdown 交付。 |
| ui-ux-pro-max（nextlevelbuilder） | 沿用全域版。已比對本機 SKILL.md 與上游 `72e5fc76a4f3eb37747dc472cb3091bd46e7752a`，正規化換行後內容相符。本機 SHA-256 `39a82568d06b2555ad248afa7dfd035ed991c5d8bd23ae53460bf955da3af967`。 [上游 SKILL.md](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill/blob/72e5fc76a4f3eb37747dc472cb3091bd46e7752a/.claude/skills/ui-ux-pro-max/SKILL.md) | 實際執行 `dragging movements` 與 `reflow zoom responsive overflow` 的 UX 搜尋，應用到 G01–G04 的拖曳替代、320 px 導覽重排、44 px 點按區、表格容器與地圖操作。 |
| heuristic-evaluation（全域同名版本） | 初次走查同步讀取 Brian Ciou 版本以執行虛擬專家及無障礙檢查。Git blob 與上游 `b094ab8a050661bc4cbc27d4ccde4d429ae196a1` 相符；本機 SHA-256 `e6f61c0686207f283bf43c23e4c543cf9a47717745f1966a21adf7e661b79265`。全域檔案原位保留。 [上游 SKILL.md](https://github.com/brianciou/heuristic-evaluation/blob/b094ab8a050661bc4cbc27d4ccde4d429ae196a1/SKILL.md) | 220 個響應式狀態、H1–H10 的錯誤復原及操作證據，沿用同一批畫面複核。 |

## 問題與複評

| ID | 評分項目／原則 | 原始 → 複評 | 重現與修正 | 證據 |
| --- | --- | --- | --- | --- |
| G01 | 內容互動／H1、H3、H7 | 3 → 0 | 在已有兩站的私人日程按住公園散步把手，捲動至街區展館再放開。Chromium 在捲動後啟動游標下方連結的原生拖曳，觸發 `pointercancel`、失去 capture。容器於排序期間取消原生 `dragstart`，以即時邊緣捲動及放手座標重新命中。取消、落點高亮、順序及發布重讀皆有斷言。 | [前](evidence/drag-before.png) · [後](evidence/drag-after.png) · [事件](evidence/drag-pointer.txt) · [ItineraryOrderHandle](../../../src/scheduling/ItineraryOrderHandle.tsx) · [原 CI](https://github.com/yyyunx/SPA01/actions/runs/48444091194) |
| G02 | RWD／H4、H8 | 2 → 0 | 320 px 登入後的「我的旅程」、「帳號設定」被擠成字級換行，且缺少當前頁標記。窄螢幕讓導覽整組換行，連結文字保留完整；使用 `aria-current` 並可視辨識。Logo 回首頁。 | [前](evidence/before-header-320.png) · [後](evidence/rwd/320/private.webp) · [樣式](../../../src/app/styles.css) · [ui-polish](../../../tests/e2e/ui-polish.spec.ts) |
| G03 | RWD／H4、H7 | 2 → 0 | 320 px 開啟景點候選；原先 Logo 35 px、候選地圖預覽與手動填寫 40 px，MapLibre 原生縮放按鈕 29 px。這些入口與手機地圖按鈕均提高至 44 CSS px。 | [原候選](evidence/before-search-320.png) · [新候選](evidence/rwd/320/search.webp) · [地圖](evidence/rwd/320/map.webp) · [places.css](../../../src/places/places.css) · [place-discovery](../../../tests/e2e/place-discovery.spec.ts) |
| G04 | 內容互動／H2、H10 | 1 → 0 | 開啟景點地圖並操作縮放，原有英文操作名稱與雙指提示。為 MapLibre 補上繁中縮放、操作提示及圖資切換文字；景點卡用「已定位」描述狀態。 | [前](evidence/before-map-320.png) · [後](evidence/rwd/320/map.webp) · [PlacesMap](../../../src/places/PlacesMap.tsx) |
| G05 | 內容互動／H3、H9 | 2 → 1 | 在訪客景點輸入名稱後點首頁 Logo，原版直接離開並捨棄草稿。景點和日程有修改時，站內頁面連結與重新整理提供離開確認，取消會保留表單；正常儲存或取消編輯後清理監聽。 | [前](evidence/draft-before.png) · [後](evidence/draft-after.png) · [共用保護](../../../src/lib/use-warn-unsaved-changes.ts) · [guest E2E](../../../tests/e2e/guest.spec.ts) |
| G06 | 內容互動／H5、H7 | 3 → 0 | 未登入開啟私人邀請，舊版將含一次性權杖的返回路徑放入登入網址查詢。改以瀏覽器導覽狀態續接，兼容並清除舊的 `next` 查詢參數。開啟忘記密碼、返回登入、重新整理、登入及單次兌換仍可完成。 | [前](evidence/grading-invite-before.png) · [後](evidence/grading-invite-after.png) · [假邀請導向軌跡](evidence/invite-route.json) · [邀請測試](../../../tests/e2e/invites.spec.ts) · [登入續接](../../../src/account/Account.tsx) |

嚴重度 0＝未構成問題、1＝外觀或文字小瑕疵、2＝有實質使用影響、3＝重要任務中斷或可能影響私人資訊、4＝無法繼續或造成災難性影響。六個問題的前後統計如下。

| 階段 | 0 | 1 | 2 | 3 | 4 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 原版 | 0 | 1 | 3 | 2 | 0 |
| 複評 | 5 | 1 | 0 | 0 | 0 |

## RWD 矩陣

以 Chromium 實際完成下列 20 個畫面狀態，逐格留圖與記錄根文件視窗寬度、整頁捲動寬度、可見控制溢出與點按高度。每一欄連至畫面資料夾。橫向 844×390；200% 使用瀏覽器縮放 API，1280×900 視窗實測 CSS 寬度為 640 px。

| 畫面／已操作到的狀態 | [320](evidence/rwd/320) | [375](evidence/rwd/375) | [390](evidence/rwd/390) | [430](evidence/rwd/430) | [768](evidence/rwd/768) | [1024](evidence/rwd/1024) | [1280](evidence/rwd/1280) | [1440](evidence/rwd/1440) | [1920](evidence/rwd/1920) | [橫向](evidence/rwd/landscape) | [200%](evidence/rwd/zoom200) |
| --- | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| 首頁／主入口 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 登入／Email、密碼 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 註冊／欄位與指引 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 旗艦 Demo／首頁與每日行程 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 智慧排程／切換三選項 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 展開四法比較 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Trip Rescue／第二天、下雨選項 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 分帳／示範 Dashboard | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 個人預算／示範 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 還款與結清／示範 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Guest／自訂旅程 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 景點收藏／蓮池潭候選 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 景點表單／帶入地址、展開選填 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| OSM／放大、點標記、景點詳情 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 登入後匯入／預覽 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 私人旅程／登入後新增 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 私人每日行程／手動編排 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 邀請／切換成檢視者 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 成員管理／角色列表 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 私人分帳／初始設定 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |

220 個狀態均無整頁水平溢出、受檢可見控制超出視窗、未處理頁面錯誤或 Console Error。數值表格可在容器內水平捲動。390 px 雙指模擬與 1440 px 滑鼠均成功移動 OpenFreeMap 底圖，定位標記隨地圖平移。另用滑鼠、鍵盤、模擬觸控及多個獨立帳號覆蓋需交易或其他權限才能重現的操作。 [測量與主控台記錄](evidence/layout-results.json)

## 內容互動矩陣

| 流程 | 新手走查 | 熟手／錯誤分支 | 自動化與驗證證據 |
| --- | --- | --- | --- |
| 首頁與帳號 | 由主入口到示範、訪客、登入與註冊；欄位可讀 | Logo、導覽當前頁、上一頁／下一頁／重整、密碼重設、登出與帳號維護 | `ui-polish`、`session` |
| Guest 與 Demo | 虛構角色區分、建立本機旅程、重新整理 | 本機資料損壞、離線、重設確認、版本衝突、保留草稿 | `demo`、`guest`、`guest-recovery` |
| 私人旅程 | 新增、編輯、開啟、管控旅程狀態 | 深層路由、兩帳號同步、離線與權限撤回 | `trips`、`members`、Rules |
| 景點編輯及批次 | 搜尋、核對地址同名、帶入、手動填補、編輯與確認移除 | CSV、Maps、容量、同名異地、錯列、離線預覽、部分失敗重送 | `places`、`place-discovery`、`place-import`、`maps-import` |
| 地圖、來源與外部連結 | 點卡片、點標記、縮放與查看詳情，缺少連結清楚顯示 | 地圖不可用改用清單，Google Maps 名址搜尋、直接連結及座標備援 | `itinerary-map`、`places`、`place-discovery`、真實 Google Maps 操作 |
| 每日行程 | 加入收藏／固定活動、時間、儲存及取消 | 滑鼠／觸控拖曳、取消、上下與快捷鍵、跨日、硬衝突、併發與回線 | `itinerary-order`、`itinerary`、`itinerary-map` |
| 投票／公平性 | 選景點與投票，確認票數和可選範圍 | 即時票數、角色、重送與限額；同名旅伴用旅程辨識碼 | `votes`、`heuristic-fixes`、Rules |
| 智慧排程 | 三選項、預覽、比較、再確認套用 | 四法同輸入、限制、過期輸入、必去保護、鍵盤選擇 | `smart-schedule`、`compare-schedules`、`ui-polish`、效能案例 |
| Trip Rescue | 第二天選事件、看差異、取消或確認 | 六事件、過期／重算、固定與已過活動、原子套用及歷史 | `rescue`、`guest-rescue`、`guest-recovery`、Rules |
| 支出及預算 | 建立總預算、個人上限、登記支出 | 最小貨幣單位、超支、更新競爭、重整與隱私 | `finance`、`personal-budget`、Rules |
| 還款 | 登記、部分還款、收款方確認與結清 | 待確認不入帳、撤回／更正、重複防護及權限 | `repayment`、`heuristic-fixes`、Rules |
| 成員與邀請 | 選角色、核對摘要、取消或確認加入 | 同名辨識、兩帳號同時兌換、失權、登入續接、清除網址查詢 | `invites`、`members`、`heuristic-fixes`、Rules |
| 訪客匯入 | 登入、來源預覽、確認帳號、匯入及開啟私人旅程 | 換帳號、取消、回應遺失、重送、保留來源與確認限制 | `guest-import`、`guest-import-selection`、Rules |

## Nielsen H1–H10 矩陣

| 原則 | 新手操作結果 | 熟手／例外操作結果 | 評分證據 |
| --- | --- | --- | --- |
| H1 系統狀態可見 | 搜尋、登入、邀請、載入與儲存各有狀態，成功才顯示已儲存。 | 已選草稿可辨識，忙碌時防重送，過期拒絕與錯誤分開。 | 登入、景點搜尋、重送、救援、還款案例 |
| H2 貼近真實世界 | 繁中旅遊詞、台灣日期及金額格式，地圖指引已本地化。 | 可展開營業時間、交通、演算法與比較；權限及網路錯誤以任務用語提示。 | G04、日期欄位、支出與試算場景 |
| H3 使用者能掌控 | 可返回、取消、保留草稿、預覽後確認；刪除共享景點或重設示範先確認。 | Esc 取消拖曳，帳務透過已存在的更正流程；變更後離開連結與重整有警告。 | G01、G05、跨日、取消及撤回測試 |
| H4 一致性與標準 | 三個模式共用設計及主要控制，Logo 回首頁，窄版導覽清晰。 | 導覽在上一頁、下一頁與深層路由標示當前頁，危險操作有區別。 | G02、220 個視窗狀態 |
| H5 預防錯誤 | 表單阻擋無效日期、金額、景點重複、權限及時段衝突。 | 表單和交易應對重複送出、過期草稿、同名及多人成員競爭。 | G06、Rules、排程、還款與匯入競爭 |
| H6 辨識優於回想 | 可選旅伴、旅程日期、景點分類、地址和候選直接顯示。 | 地圖、收藏及時間軸聯動；外部景點連結標示來源、搜尋或備援。 | 景點探索、Google Maps、同名旅伴測試 |
| H7 彈性與效率 | 以可見按鈕完成，不必用拖曳或熟悉經緯度。 | 批次、Enter 搜尋、方向鍵、上／下移及原生指標動作。導覽續接使用瀏覽器狀態。 | G01、G03、G06 |
| H8 美觀簡約 | 主入口與當前任務清晰，選填位置、營業時間及方法比較按需展開。 | 手機切換清單與地圖，方案動作貼近選取項目，表格保留局部捲動。 | 320 px、橫向及 200% 截圖 |
| H9 協助辨識與修復錯誤 | 查無結果可手動填，地圖載入失敗可重試與保留清單。 | 離線、收據已提交後回應遺失及版本衝突會提供恢復或重新核對方式。 | 離線、過期輸入、三種匯入失敗案例 |
| H10 說明與文件 | 首頁體驗引導、空清單下一步、訪客保存邊界及同一頁欄位提示。 | 三種方案、救援操作／差異、權限與成本說明可於當下查看。 | 方案、救援、訪客與任務畫面 |

## 測試與發布

原始 CI 診斷為桌面 Chromium 的排序未更新；Windows 同一原手勢、同一順序斷言、無重試重現 5/5。第一輪並行稽核中有一個桌面案例在建立 Emulator 旅程時逾時，另 19 個實際拖曳均完成；此逾時發生在手勢前。最終獨立驗證保留所有原順序斷言，加入落點高亮、取消後清除、兩個方向按鈕與方向鍵的檢驗。

Chromium 完整初跑 120 通過、2 跳過、2 失敗。兩個失敗都是圖磚故障案例仍以英文名稱尋找已本地化的縮放按鈕，已改用可見的繁中名稱，圖磚故障與清單備援的斷言保留。針對地圖重測時，另有一次桌面案例停在 Emulator 建立旅程，已將該測試的資料準備等待由 15 秒調整為 25 秒。

桌面 WebKit 複評還發現，以滑鼠按住把手排序時，把手可能沒有鍵盤焦點，原按鍵處理收不到 Esc。改由進行中的手勢監聽並取消，保留焦點外的 Esc、取消後原順序及正常放置三個檢查。帳務案例在 WebKit 初跑一度仍顯示「正在處理支出」便達到預設斷言時限，修正測試為先等使用者可見的儲存成功，再以原斷言核對付款人。手機 WebKit 初次重載一度仍顯示共用行程載入中，測試改為等待時間軸可見，再以原斷言核對發布順序。

| 本機檢查 | 結果 |
| --- | --- |
| Type Check、Lint | 皆通過 |
| Unit、Firestore Security Rules | 120、78 通過 |
| 受影響功能 | 草稿與邀請 16 通過 |
| Chromium 預設套件 | 120 個初跑案例通過。繁中縮放定位更新後，原先失敗的 2 個圖磚備援案例通過；另有 2 個外部圖磚案例於專用執行通過。 |
| Firefox／WebKit 交叉套件 | 45 個案例皆取得通過證據。首輪 43/45，失敗的桌面 WebKit 支出回饋及 Esc 取消經修正後通過，並複驗 Firefox 與手機 WebKit 的排序和支出。 |
| Chromium 排序回歸 | 滑鼠 10/10，觸控 10/10，零重試。兩個專案皆驗證鍵盤、上下移、發布與重整。 |
| Production Build、QA Build、Release Check | 皆通過 |
| OpenFreeMap 與外部景點連結 | 需要 `TRIPSYNC_REAL_MAP=1` 的兩個案例在預設套件跳過，另開啟旗標後，桌面與手機 Chromium 的真實圖磚及地圖選點皆通過。Chromium 也實開蓮池潭風景區、駁二藝術特區、安平古堡，核對搜尋頁所顯示的景點或街址。 |

## 驗證限制

- 手機、橫向及觸控採 Playwright／Chromium 模擬，WebKit 覆蓋瀏覽器引擎，尚無實體手機與原生 Safari 的測試。Firefox 與桌面 WebKit 使用滑鼠及鍵盤，手機 WebKit 驗證替代排序；CDP 原生觸控注入由手機 Chromium 執行。
- 草稿警告涵蓋景點、Demo／Guest／私人日程的站內頁面連結及重新整理。SPA 瀏覽器歷史跳轉、所有頁內分頁切換和其他表單未統一攔截；編輯畫面仍提供明確儲存及取消。清掉站台資料或強制關閉瀏覽器時，由各模式現有保存邊界決定結果。
- 測試涵蓋代表資料、角色及主要錯誤分支。郵件重設測試使用 Emulator，外部郵件實收、所有圖磚節點及所有 Google 搜尋結果不可由此推論。測試帳號與旅程資料使用 Emulator。

## 2026-12-10 正式發布紀錄

程式版本 `32496ed2090f4d19b196447d60be4c62afdf592a`。GitHub Actions 的型別、Lint、單元、Emulator 整合與 Rules、三瀏覽器及 Build 步驟全數通過。 [發布版本](https://github.com/yyyunx/SPA01/commit/32496ed2090f4d19b196447d60be4c62afdf592a) · [GitHub Actions](https://github.com/yyyunx/SPA01/actions/runs/48495335600)

| 環境 | Hosting 版本 | 前一個可回復版本 | 煙霧測試 |
| --- | --- | --- | --- |
| [QA](https://tripsync-qa-20261202.web.app) | `4c548af22305a88d` | `ad47c4249996acd4` | 檔案雜湊與專案隔離、首頁與示範、訪客搜尋、存草稿保護、邀請導向。用兩個 QA 測試帳號核對 Email 登入、邀請、私人搜尋和即時同步，再停用該次測試帳號。 |
| [正式站](https://spa01-4f7cbdfb02.web.app) | `b619ca66d650a13c` | `2f5d5b0c13bcd118` | 檔案雜湊、首頁、直接路由、示範排程、訪客景點、登入保護、邀請查詢清除、草稿保護皆通過。初次地圖腳本等候頁面完整載入逾時，依畫面可操作狀態複驗通過。 |

兩個專案皆核對未連結帳單及已部署的 Firestore Rules 雜湊，本次只發布 Hosting。需要回復時可於各專案的 Hosting 發布紀錄選擇表中版本。 [QA Hosting](https://console.firebase.google.com/project/tripsync-qa-20261202/hosting) · [正式 Hosting](https://console.firebase.google.com/project/spa01-4f7cbdfb02/hosting)
