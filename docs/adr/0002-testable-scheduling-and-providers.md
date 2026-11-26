---
status: accepted
---

# 獨立排程模組與可替換提供者

排程需要可用相同輸入比較四種方法，也需要在底圖中斷時照常運作。採獨立 TypeScript 排程模組，底圖、景點搜尋與交通時間各自替換。直接把演算法綁在 React、Firestore 或路線服務，會限制重現與更換供應者。

## Consequences

首版使用單日限制檢查、Greedy Insertion 與 Local Search，交通由本機估算及人工覆寫提供。接受估算與道路導航有差距，並將來源顯示在介面。
