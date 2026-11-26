## Agent skills

### Issue tracker

Track issues in `yyyunx/SPA01` on GitHub. See `docs/agents/issue-tracker.md`.

### Triage labels

Use the five default Matt Pocock triage labels. See `docs/agents/triage-labels.md`.

### Domain docs

Use a single-context layout with `GLOSSARY.md` and `docs/adr/` at the repository root. See `docs/agents/domain.md`.

## 規則

- 一律使用繁體中文進行對話與撰寫註解。
- 修改程式碼前，先簡要說明修改計畫。
- 環境變數及 API Keys 必須放在 `.env.local`，嚴禁硬編碼在程式碼裡。
- 確保 `.env.local` 不會被 Git 追蹤。
- 不得將真正的私密金鑰或伺服器端憑證暴露在前端。

## 技術棧

- 前端：React + Vite + TypeScript + Tailwind CSS
- 驗證與資料庫：Firebase Auth + Cloud Firestore
- 部署：Firebase Hosting
- 版本控制：Git + GitHub
- 任務管理：GitHub Issues
