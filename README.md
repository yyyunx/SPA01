# TripSync

使用 React、TypeScript 與 Firebase 的多人旅遊規劃平台。[TripSync 規格](https://github.com/yyyunx/SPA01/issues/1)

## 本機環境

使用 Node.js 24.12 以上的 24 LTS 版本及 npm。執行 `npm ci` 後用 `npm run dev` 開啟本機網站。由 `.env.example` 建立 `.env.local`，填入同一個 Firebase Web 應用程式的公開 SDK 設定。`.env.local` 由 Git 忽略。`VITE_` 變數會編進用戶端，只能放公開設定。

需要與正式環境隔離時，可開啟 `VITE_USE_FIREBASE_EMULATORS=true` 並另開終端執行 `npm run emulators`。模擬器使用 `demo-tripsync` 專案 ID，測試資料僅寫入本機模擬器。

## 驗證

- `npm run typecheck` 及 `npm run lint`
- `npm test` 執行單元測試。
- `npm run test:emulators` 啟動 Firebase Auth、Firestore 模擬器，執行規則與瀏覽器測試。首次需用 `npx playwright install chromium` 安裝瀏覽器。CI 使用 Java 21。
- `npm run build` 產生 Hosting 可使用的靜態檔案。
