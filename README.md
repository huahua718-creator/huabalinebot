# 華爸的數位魔法 - LINE Bot 專案 (極速優化與六合一整合版)

本專案為 LINE Bot（校內資訊系統指引 Bot / 華爸的數位魔法）的完整備份與升級版本。已全面優化回應速度（導入雙軌極速分流、微知識切片與多級快取），並與 DevPromote-Bot 整合於同一 Google 試算表。

---

## 📌 雲端設定（Script Properties）

所有機密金鑰與試算表 ID 皆透過 Google Apps Script 的 **「專案設定 → 指令碼屬性 (Script Properties)」** 管理，不進版控：

| 屬性鍵名 | 說明 |
| :--- | :--- |
| `LINE_ACCESS_TOKEN` | LINE Messaging API Channel Access Token（必填） |
| `GEMINI_API_KEY` | Google Gemini API Key（必填） |
| `ADMIN_USER_ID` | 管理員 LINE User ID（必填，用於許願與回饋通知） |
| `ADMIN_EMAIL` | 管理員信箱（選填） |
| `SPREADSHEET_ID` | 統一 Google 試算表 ID（必填） |
| `LIFF_ID` | 像素校園 LIFF ID（選填，預設使用專案 LIFF） |
| `LINE_LOGIN_CHANNEL_ID` | LINE Login Channel ID（用於後端驗證 LIFF 憑證，未填則自動取 `LIFF_ID` 前綴） |
| `SCRATCH_CARD_GAS_API_URL` | 聖誕刮刮樂 GAS API 網址（選填） |

---

## ⚡ 核心極速優化特色

1. **雙軌極速分流 (Dual-Track Fast-Path)**：
   - 點選標準功能按鈕（功能說明、如何設定、注意事項等）：直接從快取直出，**0.3 秒內極速秒回**（跳過 AI 推論）。
   - 自然語言疑難雜症：自動切出 2～4 則精準微知識切片，餵給 Gemini 2.5 Flash，**1 秒左右親切自然回覆**。
2. **多級記憶體快取 (CacheService)**：
   - QA 知識庫自動快取 30 分鐘，消除 Google Sheets 重複 I/O 阻塞。
   - LINE 用戶稱呼快取 6 小時，避免每則訊息重複打 LINE Profile API。
3. **微知識切片 (Topic Slicing)**：
   - 依照問題自動關鍵字篩選最關聯的 300～500 字知識庫，告別把數千字全篇塞給 AI 的延遲與幻覺問題。

---

## 📑 六合一主試算表分頁結構

統一 Google 試算表（由 `SPREADSHEET_ID` 設定）共包含 6 個分頁：

| 分頁名稱 | 職責所屬 | 用途說明 |
| :--- | :--- | :--- |
| `Projects` | DevPromote-Bot | 社群推廣專案資料庫（成績系統、開票系統等） |
| `SystemState` | DevPromote-Bot | Telegram 審核暫存快取狀態 |
| `QA` | LINE Bot | 智慧客服問答庫（系統名稱、功能分類、說明內容、圖片網址） |
| `Users` | LINE Bot | 用戶通訊錄與互動時間記錄 |
| `Logs` | LINE Bot | 用戶互動與提問日誌 |
| `Feedback` | LINE Bot | 老師回饋與建議意見箱 |

---

## 🛠️ 開發與同步方式 (使用 Clasp)

本專案支援本機 Clasp CLI 雙向同步：

1. 開啟終端機並切換至 `AppsScript` 資料夾：
   ```bash
   cd AppsScript
   ```
2. 拉取最新雲端程式碼：
   ```bash
   clasp pull
   ```
3. 本機修改後推播回雲端：
   ```bash
   clasp push
   ```
