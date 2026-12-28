/**
 * ============================================================================
 * 專案名稱：華爸的數位魔法 - LINE Bot 智慧客服與系統指引 (極速高效旗艦版)
 * 核心特色：
 *  1. 雙軌極速分流：常見功能分類 0.3 秒秒回，開放問答才啟動 Gemini 2.5 Flash
 *  2. 微知識切片 (Topic Slicing)：精準提取關聯手冊，大幅提升 AI 回覆速度與品質
 *  3. 多級記憶體快取：QA 知識庫與用戶稱呼全快取化，消除重複 Sheets/LINE I/O 阻塞
 *  4. 統一資料庫架構：整合 DevPromote-Bot 與 LineBot 於同一 Google 試算表
 * ============================================================================
 */

// 1. 環境設定與金鑰讀取（全面由 GAS Script Properties 讀取，嚴禁於原始碼硬編碼機密）
const SCRIPT_PROPS = PropertiesService.getScriptProperties().getProperties();
const LINE_ACCESS_TOKEN = SCRIPT_PROPS['LINE_ACCESS_TOKEN'] || '';
const ADMIN_USER_ID = SCRIPT_PROPS['ADMIN_USER_ID'] || '';
const GEMINI_API_KEY = SCRIPT_PROPS['GEMINI_API_KEY'] || '';
const ADMIN_EMAIL = SCRIPT_PROPS['ADMIN_EMAIL'] || '';
const HUMAN_MODE_PROP_KEY = 'HUMAN_MODE_MAP';
const HUMAN_MODE_TIMEOUT_MS = 12 * 60 * 60 * 1000; // 12 小時自動恢復 AI 回應

// 統一試算表 ID（由 GAS Script Properties 設定 SPREADSHEET_ID）
const SPREADSHEET_ID = SCRIPT_PROPS['SPREADSHEET_ID'] || '';
const PORTAL_WEB_URL = 'https://huabamagic.com';
// 若已建立 LINE LIFF App，可於 GAS Script Properties 設定 LIFF_ID
const LIFF_ID = SCRIPT_PROPS['LIFF_ID'] || '2012739663-SWEEOIId';
const PORTAL_LIFF_URL = LIFF_ID ? `https://liff.line.me/${LIFF_ID}` : PORTAL_WEB_URL;
// LINE Bot 對外發送之工具總入口統一對齊 huabamagic.com
const PORTAL_URL = PORTAL_WEB_URL;
// 期間限定：聖誕刮刮樂 2026-12-25 到期後自動切換下一季節活動（避免跨檔 top-level TDZ，使用函式動態判斷）
const CHRISTMAS_PORTAL_CARD = Date.now() <= new Date('2026-12-25T23:59:59+08:00').getTime();
const SCRATCH_CARD_LIFF_ID = SCRIPT_PROPS['SCRATCH_CARD_LIFF_ID'] || '2012966023-6sNt2hVz';
const SCRATCH_CARD_LIFF_URL = SCRIPT_PROPS['SCRATCH_CARD_LIFF_URL'] || `https://liff.line.me/${SCRATCH_CARD_LIFF_ID}`;
const SCRATCH_CARD_GAS_API_URL = SCRIPT_PROPS['SCRATCH_CARD_GAS_API_URL'] || '';
// 互動派對：雙人默契大考驗（LINE 雙手機派對版）LIFF 入口
const COUPLE_GAME_LIFF_ID = SCRIPT_PROPS['COUPLE_GAME_LIFF_ID'] || '2013078281-GiR4ATmy';
const COUPLE_GAME_LIFF_URL = SCRIPT_PROPS['COUPLE_GAME_LIFF_URL'] || `https://liff.line.me/${COUPLE_GAME_LIFF_ID}`;

/**
 * 取得統籌主試算表實例（優先開啟統一主試算表 DEFAULT_SPREADSHEET_ID）
 * @returns {GoogleAppsScript.Spreadsheet.Spreadsheet}
 */
function getAppSpreadsheet() {
  if (SPREADSHEET_ID) {
    try {
      return SpreadsheetApp.openById(SPREADSHEET_ID);
    } catch (e) {}
  }
  try {
    const active = SpreadsheetApp.getActiveSpreadsheet();
    if (active) return active;
  } catch (e) {}
  throw new Error("找不到可用的試算表，請確認 SPREADSHEET_ID。");
}

/**
 * 3D 像素校園 (Pixel Campus v3.5) GET API 入口：讀取許願池 (Wishes)、按讚數 (Likes)、個人已讚與線上訪客
 */
function doGet(e) {
  try {
    const params = (e && e.parameter) || {};
    if (params.action === 'clearCache') {
      clearQACache();
      return ContentService.createTextOutput(JSON.stringify({
        status: 'ok',
        message: 'QA cache cleared',
        systems: getDynamicSystems()
      })).setMimeType(ContentService.MimeType.JSON);
    }
    if (params.action === 'initSheets') {
      const msg = unifyMasterSpreadsheet();
      return ContentService.createTextOutput(JSON.stringify({
        status: 'ok',
        message: msg
      })).setMimeType(ContentService.MimeType.JSON);
    }
    if (params.action === 'syncQuickFormQA') {
      const res = syncQuickFormQA_();
      return ContentService.createTextOutput(JSON.stringify(res))
        .setMimeType(ContentService.MimeType.JSON);
    }
    if (params.action === 'syncMakerFlowQA') {
      const res = syncMakerFlowQA_();
      return ContentService.createTextOutput(JSON.stringify(res))
        .setMimeType(ContentService.MimeType.JSON);
    }
    if (params.action === 'liveSync') {
      const syncRes = handleCampusLiveSync_();
      return ContentService.createTextOutput(JSON.stringify(syncRes))
        .setMimeType(ContentService.MimeType.JSON);
    }
    const result = handleCampusGetAll({});
    return ContentService.createTextOutput(JSON.stringify(result))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ status: 'error', message: err.message }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

/**
 * LINE Webhook 與 3D 像素校園互動 POST 主要接收入口
 */
function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return ContentService.createTextOutput(JSON.stringify({ status: 'ok' }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    const json = JSON.parse(e.postData.contents);

    // 🌐 分流 1：處理 3D 像素校園 v3.6 許願池、按讚、線上同逛與憑證驗證請求
    if (json.action === 'getAll') {
      const res = handleCampusGetAll(json);
      return ContentService.createTextOutput(JSON.stringify(res))
        .setMimeType(ContentService.MimeType.JSON);
    }
    if (json.action === 'addWish') {
      const res = handleCampusAddWish(json);
      return ContentService.createTextOutput(JSON.stringify(res))
        .setMimeType(ContentService.MimeType.JSON);
    }
    if (json.action === 'addLike') {
      const res = handleCampusAddLike(json);
      return ContentService.createTextOutput(JSON.stringify(res))
        .setMimeType(ContentService.MimeType.JSON);
    }
    if (json.action === 'heartbeat') {
      const res = handleCampusHeartbeat(json);
      return ContentService.createTextOutput(JSON.stringify(res))
        .setMimeType(ContentService.MimeType.JSON);
    }
    if (json.action === 'setBell') {
      const res = handleCampusSetBell(json);
      return ContentService.createTextOutput(JSON.stringify(res))
        .setMimeType(ContentService.MimeType.JSON);
    }
    if (json.action === 'sendEmote') {
      const res = handleCampusSendEmote(json);
      return ContentService.createTextOutput(JSON.stringify(res))
        .setMimeType(ContentService.MimeType.JSON);
    }
    if (json.action === 'markVisited') {
      const res = handleCampusMarkVisited(json);
      return ContentService.createTextOutput(JSON.stringify(res))
        .setMimeType(ContentService.MimeType.JSON);
    }
    if (json.action === 'deleteMyVisitorData') {
      const res = handleCampusDeleteMyVisitorData(json);
      return ContentService.createTextOutput(JSON.stringify(res))
        .setMimeType(ContentService.MimeType.JSON);
    }
    if (json.action === 'cancelWishNotify') {
      const res = handleCampusCancelWishNotify(json);
      return ContentService.createTextOutput(JSON.stringify(res))
        .setMimeType(ContentService.MimeType.JSON);
    }
    if (json.action === 'trackAppEvent') {
      const res = handleTrackAppEvent_(json);
      return ContentService.createTextOutput(JSON.stringify(res))
        .setMimeType(ContentService.MimeType.JSON);
    }

    const event = json.events && json.events[0];
    if (!event) return ContentService.createTextOutput(JSON.stringify({ status: 'ok' }));

    const replyToken = event.replyToken;
    const userId = event.source.userId;
    const userCache = CacheService.getUserCache();

    // ⚡ 1. 取得用戶稱呼（快取優先，消除重複 LINE Profile API 延遲）
    const userName = getUserDisplayNameCached(userId);

    // ⚡ 2. 處理封鎖／取消好友 (unfollow) — 量測封鎖率
    if (event.type === 'unfollow') {
      recordBotMetric_('unfollow', 'user_unfollow', userId);
      return ContentService.createTextOutput(JSON.stringify({ status: 'ok' }));
    }

    // ⚡ 2. 處理加入好友 (follow) — 回覆歡迎語 ＋ 六格動作 6 張橫滑卡片
    if (event.type === 'follow') {
      setUserHumanMode_(userId, false, userName);
      registerOrUpdateUser(userId, userName);
      recordBotMetric_('follow', 'new_friend', userId);
      const welcomeMsg =
        `👋 您好 ${userName} 老師！歡迎加入「華爸的數位工具」官方帳號（@386strll）！\n` +
        `本帳號定位為「工具回訪與更新通知通道」（每月最多推播 1～2 次，不常打擾）。\n` +
        `👉 向右滑動下方 6 張卡片，即可快速開啟工具入口、本週更新、許願池、季節活動、常見問題與關於華爸：`;
      replyFlexMessage_(replyToken, buildSixCardCarousel_({ weeklyHighlights: getWeeklyHighlightLines_() }), welcomeMsg);
      return ContentService.createTextOutput(JSON.stringify({ status: 'success' }));
    }

    if (event.type !== 'message') {
      return ContentService.createTextOutput(JSON.stringify({ status: 'ok' }));
    }

    if (event.message.type !== 'text') {
      // 若使用者正處於「靜默真人客服模式」，安靜記錄非文字訊息（圖片/檔案等），不回覆也不打斷
      if (isUserInHumanMode_(userId)) {
        const msgTypeLabel = event.message.type || 'media';
        const curSys = userCache.get(userId + '_current_system') || '未指定系統（對話中）';
        touchUserHumanMode_(userId, userName, curSys);
        logUserInteraction(userName, userId, curSys, `[非文字訊息:${msgTypeLabel}]`);
        recordAdminNotice_({
          userId: userId,
          userName: userName,
          currentSystem: curSys,
          message: `[使用者傳送了 ${msgTypeLabel}（請至 LINE 官方帳號聊天室查看）]`,
          reason: '真人客服靜默模式非文字訊息',
          sourceType: '主動留言'
        });
      }
      return ContentService.createTextOutput(JSON.stringify({ status: 'ok' }));
    }

    const userMessage = event.message.text.trim();
    const availableSystems = getDynamicSystems();
    let currentSystem = userCache.get(userId + '_current_system');
    const userState = userCache.get(userId + '_state');

    // 異步/輕量記錄互動 Log（避免阻塞即時回應）
    logUserInteraction(userName, userId, currentSystem, userMessage);

    // ============================================================
    // 👑 管理員專屬高級指令判斷區 (僅 ADMIN_USER_ID 可觸發)
    // ============================================================
    if (userId === ADMIN_USER_ID) {
      const normalizedMsg = userMessage.replace(/：/g, ":");

      // 👑 管理員指令 0：顯示指令選單
      const adminKeywords = ["指令", "管理員指令", "指令表", "help", "HELP"];
      if (adminKeywords.includes(userMessage.trim())) {
        const adminCommandMenu = 
`🛠️ 【管理員高級指令清單】

1. 📩 **回覆 / 訊息轉發**：
   👉 \`回覆:姓名或職稱:內容\`
   (範例：\`回覆:張老師:成績系統已開通權限！\`)

2. 📅 **建立 Google 日曆行程**：
   👉 \`排行程:行程標題:時間\`
   (範例：\`排行程:協助輔導成績系統:09/25 10:00\`)

3. 📝 **快速新增問答 (QA)**：
   👉 \`新增問答:系統-分類-說明內容\`

4. 📊 **查看系統運作統計**：
   👉 輸入 \`統計\`

5. 🧹 **手動清除 QA 快取**：
   👉 輸入 \`清除快取\`

6. 📬 **管理員日報彙整 (08:00 / 20:00 / 21:00)**：
   👉 \`日報\`（精簡全覽版：一次看 5 大系統）
   👉 \`客服日報\`（20:00 班：入口網站＋Bot 客服）
   👉 \`作品日報\`（21:00 班：刮刮樂＋默契遊戲＋物理網）
   👉 \`待處理\` / \`立即彙整\` / \`建立彙整排程\`

7. 🔇 **真人客服靜默模式管理 (12小時自動恢復)**：
   👉 \`靜默名單\`（查看目前不自動回覆的使用者）
   👉 \`結案:姓名\`（或 \`結案:姓名:補充通知\`，提早恢復 AI）`;

        replyQuickButtons(replyToken, adminCommandMenu + "\n\n8. 🌐 **官方帳號維護**：\n   👉 `週報`（許願池每週彙整）｜`月報`（推播/點擊/許願/封鎖率）｜`對齊新網址`（QA/Projects 舊連結轉換）", ["日報", "週報", "月報", "對齊新網址"]);
        return ContentService.createTextOutput(JSON.stringify({ status: 'success' }));
      }

      if (userMessage === "週報" || userMessage === "許願週報") {
        const weeklyReport = sendWeeklyFeedbackDigest_({ pushToAdmin: false });
        replyMessage(replyToken, weeklyReport);
        return ContentService.createTextOutput(JSON.stringify({ status: 'success' }));
      }

      if (userMessage === "月報" || userMessage === "成效") {
        const monthlyReport = getBotMonthlyMetricsReport_();
        replyMessage(replyToken, monthlyReport);
        return ContentService.createTextOutput(JSON.stringify({ status: 'success' }));
      }

      if (userMessage === "對齊新網址") {
        const migRes = migrateQASheetUrlsToHuabamagic_();
        clearQACache();
        replyMessage(replyToken, migRes.message);
        return ContentService.createTextOutput(JSON.stringify({ status: 'success' }));
      }

      // 👑 管理員指令：立即在 LINE 查看精簡全覽日報／分時段日報
      if (userMessage === "日報" || userMessage === "今日報告" || userMessage === "營運日報") {
        const reportText = buildDailyLineSummaryReport_();
        replyQuickButtons(replyToken, reportText, ["客服日報", "作品日報", "待處理", "切換系統"]);
        return ContentService.createTextOutput(JSON.stringify({ status: 'success' }));
      }
      if (userMessage === "客服日報") {
        const reportText = buildCoreDailyLineReport_();
        replyQuickButtons(replyToken, reportText, ["作品日報", "待處理", "靜默名單", "切換系統"]);
        return ContentService.createTextOutput(JSON.stringify({ status: 'success' }));
      }
      if (userMessage === "作品日報") {
        const reportText = buildWorksDailyLineReport_();
        replyQuickButtons(replyToken, reportText, ["客服日報", "日報", "切換系統"]);
        return ContentService.createTextOutput(JSON.stringify({ status: 'success' }));
      }

      // 👑 管理員指令：查看目前處於靜默真人模式的名單
      if (userMessage === "靜默名單" || userMessage === "接管名單" || userMessage === "客服名單") {
        replyQuickButtons(replyToken, getActiveHumanModeListText_(), ["待處理", "指令", "切換系統"]);
        return ContentService.createTextOutput(JSON.stringify({ status: 'success' }));
      }

      // 👑 管理員指令：提早結案並恢復使用者 AI 回應（格式：結案:姓名 或 結案:姓名:給對方的說明）
      if (normalizedMsg.startsWith("結案:") || normalizedMsg.startsWith("恢復AI:") || normalizedMsg.startsWith("解除靜音:")) {
        const parts = normalizedMsg.split(":");
        const targetName = (parts[1] || '').trim();
        const closingNote = parts.slice(2).join(":").trim();

        if (!targetName) {
          replyMessage(replyToken, "⚠️ 請指定使用者名稱，格式：\n結案:姓名\n或\n結案:姓名:已為您處理完成！");
          return ContentService.createTextOutput(JSON.stringify({ status: 'success' }));
        }

        const targetUserId = findUserIdByNameOrRole(targetName);
        if (!targetUserId) {
          replyMessage(replyToken, `⚠️ 找不到名稱為【${targetName}】的使用者，請先輸入「靜默名單」確認名稱。`);
          return ContentService.createTextOutput(JSON.stringify({ status: 'success' }));
        }

        const wasHuman = isUserInHumanMode_(targetUserId);
        setUserHumanMode_(targetUserId, false, targetName);
        if (closingNote) {
          pushMessage(targetUserId, `✅【華爸處理完成通知】\n${closingNote}\n\n🤖 AI 客服小幫手已為您恢復服務，歡迎隨時點選「切換系統」或直接提問！`);
        }
        replyMessage(
          replyToken,
          `✅ 已將【${targetName}】結案並恢復 AI 自動回覆模式！${wasHuman ? '' : '（該用戶原先未在靜默模式）'}${closingNote ? '\n📩 已同步推送結案說明給對方。' : '\n（靜默結案，未額外推播訊息給對方）'}`
        );
        return ContentService.createTextOutput(JSON.stringify({ status: 'success' }));
      }

      // 👑 管理員指令：手動清除快取
      if (userMessage === "清除快取" || userMessage === "刷新快取") {
        clearQACache();
        replyMessage(replyToken, "✅ 已成功清除 QA 知識庫與模型快取！下次查詢將自動讀取最新試算表資料。");
        return ContentService.createTextOutput(JSON.stringify({ status: 'success' }));
      }

      // 👑 管理員指令：查看待處理彙整清單
      if (userMessage === "待處理" || userMessage === "待處理留言" || userMessage === "查看待處理") {
        replyQuickButtons(replyToken, getAdminDigestPreviewText_(), ["立即彙整", "建立彙整排程", "統計", "切換系統"]);
        return ContentService.createTextOutput(JSON.stringify({ status: 'success' }));
      }

      // 👑 管理員指令：立即寄送統整報告
      if (userMessage === "立即彙整" || userMessage === "寄送報告" || userMessage === "立即寄送彙整") {
        const res = sendScheduledAdminDigest({ manual: true });
        replyMessage(replyToken, res.message);
        return ContentService.createTextOutput(JSON.stringify({ status: 'success' }));
      }

      // 👑 管理員指令：設定每日 08:00 / 20:00 自動彙整排程
      if (userMessage === "建立彙整排程" || userMessage === "設定排程") {
        const triggerMsg = setupAdminDigestTriggers();
        replyMessage(replyToken, triggerMsg);
        return ContentService.createTextOutput(JSON.stringify({ status: 'success' }));
      }

      // 👑 管理員指令 1：一鍵回覆 / 訊息轉發
      if (normalizedMsg.startsWith("回覆:") || normalizedMsg.startsWith("轉發:")) {
        const parts = normalizedMsg.split(":");
        if (parts.length >= 3) {
          const targetName = parts[1].trim();
          const replyText = parts.slice(2).join(":").trim();
          const targetUserId = findUserIdByNameOrRole(targetName);

          if (targetUserId) {
            pushMessage(targetUserId, `📩【來自華爸的訊息】\n\n${replyText}`);
            const silentHint = isUserInHumanMode_(targetUserId)
              ? `\n（對方目前仍為靜默真人模式，對話結束可輸入：結案:${targetName}）`
              : '';
            replyMessage(replyToken, `✅ 已成功發送訊息給【${targetName}】！${silentHint}`);
          } else {
            replyMessage(replyToken, `⚠️ 找不到名稱或職稱為【${targetName}】的使用者，請確認通訊錄或該師是否已加入好友。`);
          }
        } else {
          replyMessage(replyToken, "⚠️ 格式不正確！正確格式為：\n回覆:姓名:訊息內容");
        }
        return ContentService.createTextOutput(JSON.stringify({ status: 'success' }));
      }

      // 👑 管理員指令 2：建立 Google 日曆行程
      if (normalizedMsg.startsWith("排行程:")) {
        const parts = normalizedMsg.split(":");
        if (parts.length >= 3) {
          const title = parts[1].trim();
          const timeStr = parts[2].trim();
          const resultMsg = addCalendarEvent(title, timeStr, null, "由 LINE Bot 自動建立");
          replyMessage(replyToken, resultMsg);
        } else {
          replyMessage(replyToken, "⚠️ 正確格式為：\n排行程:協助處理成績系統:09/25 10:00");
        }
        return ContentService.createTextOutput(JSON.stringify({ status: 'success' }));
      }

      // 👑 管理員指令 3：直接新增 QA 到試算表
      if (normalizedMsg.startsWith("新增問答:")) {
        const rawContent = normalizedMsg.replace("新增問答:", "").trim();
        const parts = rawContent.split("-");
        if (parts.length >= 3) {
          const resultMsg = addQAItem(parts[0].trim(), parts[1].trim(), parts.slice(2).join("-").trim());
          clearQACache();
          replyMessage(replyToken, resultMsg);
        } else {
          replyMessage(replyToken, "⚠️ 正確格式為：\n新增問答:系統-分類-說明內容");
        }
        return ContentService.createTextOutput(JSON.stringify({ status: 'success' }));
      }

      // 👑 管理員指令 4：查看系統統計
      if (userMessage === "統計" || userMessage === "查看統計") {
        const ss = getAppSpreadsheet();
        const logSheet = ss.getSheetByName('Logs');
        const userSheet = ss.getSheetByName('Users');
        
        const totalLogs = logSheet ? Math.max(0, logSheet.getLastRow() - 1) : 0;
        const totalUsers = userSheet ? Math.max(0, userSheet.getLastRow() - 1) : 0;

        const statText = `📊【LINE Bot 運作統計】\n\n👥 累計使用老師：${totalUsers} 人\n💬 累計對話次數：${totalLogs} 次\n\n詳細紀錄請參閱試算表 [Logs] 與 [Users] 頁籤。`;
        replyMessage(replyToken, statText);
        return ContentService.createTextOutput(JSON.stringify({ status: 'success' }));
      }

      // 👑 管理員指令 5：發送「3D 像素校園許願完工」LINE 推播通知
      // 格式：許願完工:試算表列號或暱稱關鍵字:想附上的體驗連結或說明
      if (normalizedMsg.startsWith("許願完工:")) {
        const parts = normalizedMsg.split(":");
        const targetKey = (parts[1] || '').trim();
        const note = parts.slice(2).join(":").trim();
        const resultMsg = notifyWishComplete_(targetKey, note);
        replyMessage(replyToken, resultMsg);
        return ContentService.createTextOutput(JSON.stringify({ status: 'success' }));
      }
    }

    // ============================================================
    // 2. 處理離開靜默／恢復 AI 與核心選單切換
    // ============================================================
    const resumeAiKeywords = ["🔄 結束留言（恢復AI）", "結束留言（恢復AI）", "結束留言(恢復AI)", "恢復AI", "恢復ai", "恢復Ai", "結束留言", "結束對話", "結束客服"];
    if (resumeAiKeywords.includes(userMessage)) {
      userCache.remove(userId + '_state');
      const wasHuman = isUserInHumanMode_(userId);
      setUserHumanMode_(userId, false, userName);

      const dynamicCategories = currentSystem ? getDynamicCategories(currentSystem) : ["切換系統"];
      if (!dynamicCategories.includes("切換系統")) dynamicCategories.push("切換系統");
      dynamicCategories.push("留言給管理員");

      const resumeReply = wasHuman
        ? `🤖 已結束管理員留言模式，AI 客服小幫手已為您恢復服務！\n請點選下方按鈕繼續查詢，或輸入任何問題。`
        : `🤖 AI 客服小幫手目前已在線為您服務！\n請點選下方按鈕查詢功能，或點擊「切換系統」瀏覽所有工具。`;
      replyQuickButtons(replyToken, resumeReply, dynamicCategories);
      return ContentService.createTextOutput(JSON.stringify({ status: 'success' }));
    }

    if (userMessage === "選單" || userMessage === "主選單" || userMessage === "六格卡片") {
      userCache.remove(userId + '_state');
      setUserHumanMode_(userId, false, userName);
      replyFlexMessage_(replyToken, buildSixCardCarousel_({ weeklyHighlights: getWeeklyHighlightLines_() }), '🧰 華爸的數位工具六大卡片選單（左右滑動瀏覽）：');
      return ContentService.createTextOutput(JSON.stringify({ status: 'success' }));
    }

    if (userMessage === "切換系統") {
      userCache.remove(userId + '_state');
      setUserHumanMode_(userId, false, userName);
      if (availableSystems.length === 0) {
        replyFlexMessage_(replyToken, buildSixCardCarousel_({ weeklyHighlights: getWeeklyHighlightLines_() }));
      } else {
        replySystemMenu(
          replyToken,
          `🏫 華爸的數位工具系統選單（總入口 ${OFFICIAL_PORTAL_URL}）：`,
          availableSystems
        );
      }
      return ContentService.createTextOutput(JSON.stringify({ status: 'success' }));
    }

    // 六格圖文選單：本週更新 → 專屬 Flex 卡片
    if (userMessage === "本週更新") {
      userCache.remove(userId + '_state');
      setUserHumanMode_(userId, false, userName);
      recordBotMetric_('keyword_click', '本週更新', userId);
      replyFlexMessage_(replyToken, {
        type: 'flex',
        altText: '🆕 本週更新快報｜huabamagic.com',
        contents: buildMenuActionCard_('weekly', { weeklyHighlights: getWeeklyHighlightLines_() })
      });
      return ContentService.createTextOutput(JSON.stringify({ status: 'success' }));
    }

    // 六格圖文選單：許願池（先回專屬 Flex 卡片；點擊卡片「✍️ 直接在 LINE 許願」才進入輸入狀態）
    if (userState === 'WAITING_WISH_MSG') {
      if (userMessage === "取消") {
        userCache.remove(userId + '_state');
        replyQuickButtons(replyToken, "已取消許願輸入。", ['工具入口', '本週更新', '常見問題']);
        return ContentService.createTextOutput(JSON.stringify({ status: 'success' }));
      }
      userCache.remove(userId + '_state');
      const nowStr = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd HH:mm:ss');
      logFeedback(userId, userName, '許願池 (LINE)', userMessage);
      try {
        const ss = getAppSpreadsheet();
        const wSheet = getOrCreateWishesSheet_(ss);
        wSheet.appendRow([nowStr, userName || '熱血老師', 'teacher', userMessage.slice(0, 150), '', userId, 'open']);
      } catch (e) {}
      recordBotMetric_('wish_submit', 'line_wish', userId);
      if (ADMIN_EMAIL) {
        sendAdminReportEmail_(
          `💡【許願池新工具線索 — LINE】${userName}`,
          `💡【許願池新工具線索 — LINE 回報】\n👤 老師：${userName}\n💬 內容：\n${userMessage}\n\n（已同步寫入 Feedback 與 Wishes 分頁，將納入本週許願彙整）`
        );
      }
      replyQuickButtons(
        replyToken,
        `🌟 收到您的許願了！\n已記錄至許願池並轉交華爸評估，我們每週會彙整大家的心願並優先開發最常被敲碗的工具！\n\n🧰 先逛逛現有免費工具：${OFFICIAL_PORTAL_URL}`,
        ['工具入口', '本週更新', '常見問題']
      );
      return ContentService.createTextOutput(JSON.stringify({ status: 'success' }));
    }

    if (userMessage === "我要許願") {
      userCache.put(userId + '_state', 'WAITING_WISH_MSG', 300);
      setUserHumanMode_(userId, false, userName);
      recordBotMetric_('keyword_click', '我要許願', userId);
      replyQuickButtons(
        replyToken,
        `✍️ 請直接輸入您想要的新教學／班務工具想法，或想改善的功能（輸入「取消」可退出）：`,
        ['取消', '工具入口', '本週更新']
      );
      return ContentService.createTextOutput(JSON.stringify({ status: 'success' }));
    }

    if (userMessage === "許願池" || userMessage === "許願") {
      userCache.remove(userId + '_state');
      setUserHumanMode_(userId, false, userName);
      recordBotMetric_('keyword_click', '許願池', userId);
      replyFlexMessage_(replyToken, {
        type: 'flex',
        altText: '🌟 華爸工具許願池｜每週彙整回饋',
        contents: buildMenuActionCard_('wish')
      });
      return ContentService.createTextOutput(JSON.stringify({ status: 'success' }));
    }

    // 六格選單與八大工具子網域關鍵字極速回覆（六格動作一律回覆專屬 Flex 卡片）
    const kwMatch = matchToolKeywordReply_(userMessage);
    if (kwMatch) {
      userCache.remove(userId + '_state');
      setUserHumanMode_(userId, false, userName);
      recordBotMetric_('keyword_click', kwMatch.metricLabel || kwMatch.matchedKey, userId);
      const cardMap = {
        menu_portal: { key: 'tools', alt: '🧰 華爸的數位工具入口｜huabamagic.com' },
        menu_faq: { key: 'faq', alt: '❓ 常見問題 FAQ｜華爸的數位工具' },
        menu_about: { key: 'about', alt: '👨‍🏫 關於華爸｜把時間還給教學，把魔法留給課堂' },
        menu_seasonal: { key: 'seasonal', alt: '🎉 本期季節活動｜華爸的數位工具' }
      };
      if (cardMap[kwMatch.matchedKey]) {
        const cm = cardMap[kwMatch.matchedKey];
        replyFlexMessage_(replyToken, {
          type: 'flex',
          altText: cm.alt,
          contents: buildMenuActionCard_(cm.key)
        });
      } else {
        replyQuickButtons(replyToken, kwMatch.text, kwMatch.quickButtons);
      }
      return ContentService.createTextOutput(JSON.stringify({ status: 'success' }));
    }

    // 互動遊戲快捷入口：直接輸入默契遊戲關鍵字立即回傳專屬入口卡片
    if (["夫妻互動遊戲", "夫妻默契"].includes(userMessage)) {
      userCache.remove(userId + '_state');
      setUserHumanMode_(userId, false, userName);
      recordBotMetric_('keyword_click', 'couple_game', userId);
      replyCoupleSyncOnly_(replyToken);
      return ContentService.createTextOutput(JSON.stringify({ status: 'success' }));
    }

    // 處理「留言給管理員」：進入真人客服靜默不回應模式（預設 12 小時自動恢復）
    if (["留言給管理員", "聯絡管理員", "詢問管理員", "求助管理員"].includes(userMessage)) {
      userCache.remove(userId + '_state');
      registerOrUpdateUser(userId, userName);
      setUserHumanMode_(userId, true, userName, currentSystem);
      const sysLabel = currentSystem ? `【${currentSystem}】` : '華爸管理員';
      replyQuickButtons(
        replyToken,
        `📩 已為您接通 ${sysLabel} 專屬留言模式！\n\n` +
        `接下來您傳送的所有文字或圖片都會直接記錄，機器人將保持靜默不插話，由華爸親自為您回覆。\n\n` +
        `💡 若對話結束想找回 AI 小幫手，請點下方「🔄 結束留言（恢復AI）」或輸入「切換系統」（若未操作也會於 12 小時後自動恢復）。`,
        ["🔄 結束留言（恢復AI）", "切換系統"]
      );
      return ContentService.createTextOutput(JSON.stringify({ status: 'success' }));
    }

    // 🔇 若目前處於「靜默真人客服模式」（12 小時內），僅記錄留言與對話，完全不自動回應！
    if (isUserInHumanMode_(userId)) {
      touchUserHumanMode_(userId, userName, currentSystem);
      recordAdminNotice_({
        userId: userId,
        userName: userName,
        currentSystem: currentSystem || '未指定系統（靜默對話中）',
        message: userMessage,
        reason: '真人客服靜默模式留言',
        sourceType: '主動留言'
      });
      logFeedback(userId, userName, currentSystem || '留言給管理員', userMessage);
      return ContentService.createTextOutput(JSON.stringify({ status: 'ok' }));
    }

    // 處理「回饋與建議」狀態
    if (userState === 'WAITING_FEEDBACK_MSG') {
      if (userMessage === "取消") {
        userCache.remove(userId + '_state');
        replyMessage(replyToken, "已取消回饋與建議輸入。");
        return ContentService.createTextOutput(JSON.stringify({ status: 'success' }));
      }

      userCache.remove(userId + '_state');
      logFeedback(userId, userName, currentSystem, userMessage);

      const dynamicCategories = getDynamicCategories(currentSystem);
      dynamicCategories.push("留言給管理員");
      const userReply = `🎉 感謝您的寶貴回饋與建議！\n已為您將意見記錄至管理後台，協助我們持續優化教學系統。`;
      replyQuickButtons(replyToken, userReply, dynamicCategories);
      return ContentService.createTextOutput(JSON.stringify({ status: 'success' }));
    }

    if (userMessage === "回饋與建議") {
      userCache.put(userId + '_state', 'WAITING_FEEDBACK_MSG', 300);
      replyQuickButtons(
        replyToken, 
        `📝 請輸入您對【${currentSystem || '華爸的數位工具'}】的回饋或建議：\n\n（您的寶貴意見會自動記錄至管理後台！）`, 
        ["取消", "切換系統"]
      );
      return ContentService.createTextOutput(JSON.stringify({ status: 'success' }));
    }

    // 判斷是否為「選擇系統名稱」
    if (availableSystems.includes(userMessage)) {
      userCache.put(userId + '_current_system', userMessage, 21600);

      const dynamicButtons = getDynamicCategories(userMessage);
      dynamicButtons.push("留言給管理員");
      const msg = `已切換至【${userMessage}】！\n請點選下方按鈕查看功能介紹與操作注意事項，或直接打字提問。\n✨ 設定、設置與試用請「使用 LINE 打開入口網站」，即可完整體驗互動功能喔：\n${PORTAL_URL}`;
      replyQuickButtons(replyToken, msg, dynamicButtons);
      return ContentService.createTextOutput(JSON.stringify({ status: 'success' }));
    }

    // 回上一階
    if (userMessage === "回上一階" && currentSystem) {
      userCache.remove(userId + '_state');
      const dynamicCategories = getDynamicCategories(currentSystem);
      dynamicCategories.push("留言給管理員");
      replyQuickButtons(replyToken, `已回到【${currentSystem}】客服選單，請選擇您要查詢的項目：`, dynamicCategories);
      return ContentService.createTextOutput(JSON.stringify({ status: 'success' }));
    }

    // ============================================================
    // ⚡ 3. 雙軌極速分流引擎 (Dual-Track Fast Engine)
    // ============================================================
    const allQA = getQADataCached();
    const systemQA = allQA.filter(item => !currentSystem || item.system.toLowerCase() === currentSystem.trim().toLowerCase());

    if (systemQA.length === 0) {
      const emptyMsg = currentSystem 
        ? `在【${currentSystem}】中找不到相關的說明內容，請確認試算表 [QA] 頁籤。`
        : `請先點選「切換系統」選擇您要了解的系統，或使用 LINE 打開網頁入口以完整體驗互動功能：${PORTAL_URL}`;
      replyQuickButtons(replyToken, emptyMsg, ["切換系統", "留言給管理員"]);
      return ContentService.createTextOutput(JSON.stringify({ status: 'success' }));
    }

    // ⚡ 分流軌道 A：精確匹配固定按鈕/分類（0.3 秒秒回，完全繞過 Gemini API！）
    const exactMatchItem = systemQA.find(item => item.category.trim() === userMessage.trim());
    if (exactMatchItem) {
      Logger.log(`⚡ 觸發極速直出軌道 (0.3s): ${exactMatchItem.category}`);
      let dynamicButtons = getDynamicCategories(currentSystem);
      dynamicButtons = dynamicButtons.filter(btn => btn.trim() !== userMessage.trim() && btn !== "回饋與建議" && btn !== "聯絡管理員" && btn !== "留言給管理員");
      dynamicButtons.push("回上一階", "切換系統", "留言給管理員");

      replyQuickButtons(replyToken, exactMatchItem.content, dynamicButtons, exactMatchItem.imageUrl);
      return ContentService.createTextOutput(JSON.stringify({ status: 'success' }));
    }

    // ⚡ 分流軌道 B：自然語言提問（微知識切片 + Gemini 1 秒流暢回應）
    Logger.log(`🤖 觸發自然語言提問，啟動知識切片 AI 推論: "${userMessage}"`);
    const relevantSlice = getRelevantKnowledgeSlice(userMessage, systemQA, 4);

    const aiResponse = callGeminiFast(userMessage, relevantSlice, currentSystem, userName);

    if (aiResponse.isHandled && aiResponse.replyText) {
      let dynamicButtons = getDynamicCategories(currentSystem);
      dynamicButtons = dynamicButtons.filter(btn => btn !== "回饋與建議" && btn !== "聯絡管理員" && btn !== "留言給管理員");
      dynamicButtons.push("回上一階", "切換系統", "留言給管理員");

      replyQuickButtons(replyToken, aiResponse.replyText, dynamicButtons, aiResponse.imageUrl);
    } else {
      const notice =
        `老師您好！這個問題目前在工具手冊中查不到確切解答，為了不給您錯誤資訊，歡迎點下方「許願池」告訴華爸您的需求或疑問！\n\n` +
        `🧰 全部免費工具總入口：${OFFICIAL_PORTAL_URL}\n` +
        `📖 完整設定教學請參考各專案 GitHub README；若需人工協助也可點「留言給管理員」。`;
      replyQuickButtons(replyToken, notice, ["許願池", "工具入口", "留言給管理員"]);
      recordAdminNotice_({
        userId: userId,
        userName: userName,
        currentSystem: currentSystem || '未指定系統',
        message: userMessage,
        reason: aiResponse.reason || '手冊無匹配解答',
        sourceType: 'AI轉達'
      });
    }

  } catch (err) {
    Logger.log("❌ doPost 異常: " + (err.stack || err.toString()));
  }

  return ContentService.createTextOutput(JSON.stringify({ status: 'success' }));
}

// ============================================================
// ⚡ 快取記憶體存取層 (消除試算表重複讀取延遲)
// ============================================================

/**
 * 取得 QA 知識庫完整資料（附帶 30 分鐘 Script 快取）
 * @returns {Array<Object>} [{ system, category, content, imageUrl }]
 */
function getQADataCached() {
  const cache = CacheService.getScriptCache();
  const cachedJson = cache.get('QA_DATA_CACHE_V4');
  if (cachedJson) {
    try {
      return JSON.parse(cachedJson);
    } catch (e) {}
  }

  const ss = getAppSpreadsheet();
  const sheet = ss.getSheetByName('QA');
  if (!sheet) return [];

  const data = sheet.getDataRange().getValues();
  const list = [];

  for (let i = 1; i < data.length; i++) {
    const sys = String(data[i][0] || '').trim();
    const cat = String(data[i][1] || '').trim();
    const content = String(data[i][2] || '').trim();
    const img = String(data[i][3] || '').trim();

    if (sys && content) {
      list.push({ system: sys, category: cat, content: normalizeToolUrls_(content), imageUrl: img });
    }
  }

  // 快取 1800 秒 (30 分鐘)
  try {
    cache.put('QA_DATA_CACHE_V4', JSON.stringify(list), 1800);
  } catch (e) {
    Logger.log("QA 快取大小超限，改用即時讀取: " + e.message);
  }

  return list;
}

/**
 * 手動清除 QA 快取
 */
function clearQACache() {
  CacheService.getScriptCache().remove('QA_DATA_CACHE_V2');
  CacheService.getScriptCache().remove('QA_DATA_CACHE_V3');
  CacheService.getScriptCache().remove('QA_DATA_CACHE_V4');
  Logger.log("✅ 已手動清除 QA 知識庫快取！");
}

/**
 * 動態取得所有註冊的系統名稱清單
 * @returns {Array<string>}
 */
function getDynamicSystems() {
  const list = getQADataCached();
  const set = new Set();
  list.forEach(item => {
    if (item.system && item.system !== "系統名稱" && item.system !== "關鍵字") {
      set.add(item.system);
    }
  });
  return Array.from(set);
}

/**
 * 動態取得特定系統的功能分類按鈕
 * @param {string} systemName 
 * @returns {Array<string>}
 */
function getDynamicCategories(systemName) {
  if (!systemName) return ["切換系統"];
  const list = getQADataCached();
  const set = new Set();

  list.forEach(item => {
    if (item.system.toLowerCase() === String(systemName).trim().toLowerCase() && item.category) {
      set.add(item.category);
    }
  });

  const categories = Array.from(set);
  categories.push("切換系統");
  return categories;
}

// ============================================================
// 🧠 微知識切片與 Gemini 2.5 Flash 極速推論模組
// ============================================================

/**
 * 根據使用者提問，透過關聯性計分提取最關鍵的 2～4 則微知識切片
 * @param {string} query 使用者提問文字
 * @param {Array<Object>} systemQA 該系統的所有 QA 資料
 * @param {number} maxItems 最多保留則數
 * @returns {string} 濃縮後的 QA Context
 */
function getRelevantKnowledgeSlice(query, systemQA, maxItems = 4) {
  const cleanQuery = String(query || '').toLowerCase().replace(/\s+/g, '');

  // 擷取 2 字詞組（Bigram）供中文字詞比對，避免未列在關鍵字表內的口語提問漏接
  const bigrams = [];
  for (let i = 0; i < cleanQuery.length - 1; i++) {
    const bg = cleanQuery.slice(i, i + 2);
    if (/^[\u4e00-\u9fa5a-z0-9]{2}$/.test(bg) && !bigrams.includes(bg)) {
      bigrams.push(bg);
    }
  }

  const keywords = [
    '物理', '軌跡', '速度', '加速度', '動畫', '光學', '波動', '力學', '遊戲',
    '投屏', '傳檔', 'p2p', '實物', '投影', '白板', 'pin',
    '對戰', '瑞士', '週期表', '迷宮', '賓果',
    '千人', '彈幕', '氣泡', '天平', '併發',
    '成績', '五標', '常模', '預警', '雷達', '手寫', '辨識',
    '大屏', '班務', '缺交', '銷案', '座位表', '抽籤', '聯絡簿', '語音',
    '自動回覆', '日曆', '公告',
    '召集人', '派報', '郵件', '亂碼', '附件',
    '簽到', 'qrcode', '掃碼', '驗證碼', 'liff',
    '綁定', '密碼', '手機', '家長', '權限', '快取', '斷線', '休眠',
    '設定', '設置', '部署', '試算表', 'excel', 'csv', '常見', '問題', 'faq'
  ];

  // 為每則 QA 計算與問題的關聯性得分
  const scored = systemQA.map(item => {
    let score = 0;
    const sys = item.system.toLowerCase();
    const cat = item.category.toLowerCase();
    const content = item.content.toLowerCase();

    // 系統名稱或分類名稱命中權重加倍
    if (cleanQuery.includes(sys) || sys.includes(cleanQuery)) score += 12;
    if (cleanQuery.includes(cat) || cat.includes(cleanQuery)) score += 10;

    // 預置領域關鍵字命中
    keywords.forEach(kw => {
      if (cleanQuery.includes(kw)) {
        if (sys.includes(kw)) score += 8;
        if (cat.includes(kw)) score += 6;
        if (content.includes(kw)) score += 5;
      }
    });

    // 中文 2 字詞組重疊計分（解決未選系統直接發問與口語長句）
    bigrams.forEach(bg => {
      if (sys.includes(bg)) score += 4;
      if (cat.includes(bg)) score += 3;
      if (content.includes(bg)) score += 2;
    });

    // 排雷類提問適度加權 FAQ 與操作注意事項
    if (/為什麼|怎麼辦|失敗|錯誤|無法|找不到|忘記|卡住|壞|亂碼|連不上/.test(cleanQuery)) {
      if (cat.includes('faq') || cat.includes('注意事項')) score += 4;
    }

    return { item, score };
  });

  // 依照關聯性降序排序
  scored.sort((a, b) => b.score - a.score);

  // 挑選最高分的 top N 筆
  const topSlices = scored.slice(0, maxItems).map(s => s.item);

  // 若完全無特定命中，預設帶入前 3 筆基礎說明
  const finalItems = topSlices.length > 0 ? topSlices : systemQA.slice(0, 3);

  let sliceText = "";
  finalItems.forEach(item => {
    sliceText += `【${item.system} - ${item.category}】\n${item.content}\n\n`;
  });

  return sliceText.trim();
}

/**
 * 極速呼叫 Gemini 2.5 Flash 產生自然、親切、結構化的回答
 * @param {string} userMessage 使用者問題
 * @param {string} qaContext 濃縮微知識切片
 * @param {string} currentSystem 系統名稱
 * @param {string} userName 提問老師姓名
 * @returns {Object} { isHandled, replyText, imageUrl }
 */
function callGeminiFast(userMessage, qaContext, currentSystem, userName) {
  if (!GEMINI_API_KEY) {
    return { isHandled: false, replyText: "", reason: "未設定 GEMINI_API_KEY" };
  }

  const partnerGreeting = userName ? `${userName} 老師` : "老師";

  const systemInstruction = [
    '你是「華爸的數位工具」官方 LINE 工具帳號（@386strll）的 AI 客服助手。',
    `正在對話的對象為：【${partnerGreeting}】。`,
    `詢問的系統：【${currentSystem || '華爸的數位工具（未指定單一系統）'}】。`,
    '',
    '【官方帳號定位與權威工具網址（嚴禁編造或使用舊 vercel 連結）】：',
    '本官方帳號定位為「回訪與更新通知通道」，不是完整教學文件庫；完整設定教學在各專案 GitHub README，所有工具統一入口在 https://huabamagic.com。',
    buildAuthoritativeToolsPrompt_(),
    '',
    '【客服職責與防幻覺規範】：',
    `1. 開頭請親切問候：「${partnerGreeting}您好！」維持專業、簡潔且溫暖的口吻，控制在 120～220 字以內方便手機閱讀。`,
    '2. 回答時請附上上方對應的正確 *.huabamagic.com 工具連結（不可輸出任何舊版臨時網域）。',
    '3. 若詢問詳細安裝或設定步驟，簡要回覆重點並引導至 https://huabamagic.com 或該專案 GitHub README。',
    '4. 嚴格禁止提及或導流至任何魔術道具商店／魔術道具入口（魔術道具與本工具帳號分開經營）。',
    '5. 【嚴格防幻覺邊界】：只能依據【參考微知識手冊】與上方權威工具表回答；若找不到明確解答，或使用者詢問尚未開發的功能，請務必回傳 {"isHandled": false, "replyText": "", "reason": "手冊無對應解答"}，由系統引導至「許願池」，絕不猜測或編造不存在的功能與操作步驟。',
    '6. 嚴格以合法 JSON 格式回傳，格式：{"isHandled": true, "replyText": "回答文字", "reason": ""}'
  ].join('\n');

  const payload = {
    contents: [
      {
        parts: [
          { text: `${systemInstruction}\n\n【參考微知識手冊】：\n${qaContext}\n\n【老師提問】：${userMessage}` }
        ]
      }
    ],
    generationConfig: {
      temperature: 0.3,
      maxOutputTokens: 500,
      response_mime_type: "application/json"
    }
  };

  // ⚡ 固定優先使用穩定高配額的 Gemini 3.5 Flash / Flash-Lite
  const candidateModels = ["gemini-3.5-flash", "gemini-3.5-flash-lite", "gemini-flash-lite-latest", "gemini-3.8-flash"];

  for (const model of candidateModels) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${GEMINI_API_KEY}`;
      const response = UrlFetchApp.fetch(url, {
        method: 'post',
        contentType: 'application/json',
        payload: JSON.stringify(payload),
        muteHttpExceptions: true
      });

      if (response.getResponseCode() === 200) {
        const json = JSON.parse(response.getContentText());
        const candidate = json.candidates && json.candidates[0];
        if (candidate && candidate.content && candidate.content.parts && candidate.content.parts[0]) {
          const rawText = candidate.content.parts[0].text;
          const parsed = JSON.parse(rawText.replace(/```json/g, '').replace(/```/g, '').trim());
          return {
            isHandled: Boolean(parsed.isHandled),
            replyText: parsed.replyText || "",
            imageUrl: ""
          };
        }
      }
    } catch (e) {
      Logger.log(`模型 [${model}] 呼叫或解析跳過: ${e.message}`);
    }
  }

  return { isHandled: false, replyText: "", reason: "Gemini 模型推論皆未成功" };
}

// ============================================================
// 📱 LINE 訊息發送與多媒體渲染層
// ============================================================

function classifySystemZone_(systemName) {
  const s = String(systemName || '').toLowerCase();
  if (/物理|軌跡|動畫|實驗|理化|科學|微積分/.test(s)) return 'animation';
  if (/投屏|對戰|千人|互動|彈幕|搶答|表單/.test(s)) return 'interactive';
  if (/成績|班務|自動回覆|導師|聯絡簿|座位/.test(s)) return 'teacher';
  return 'admin';
}

function buildScratchCardBubble_() {
  return {
    type: 'bubble',
    size: 'kilo',
    header: {
      type: 'box',
      layout: 'vertical',
      backgroundColor: '#991B1B',
      paddingAll: '16px',
      contents: [
        {
          type: 'box',
          layout: 'horizontal',
          alignItems: 'center',
          contents: [
            { type: 'text', text: '✨ 華爸的數位魔法', weight: 'bold', size: 'md', color: '#FDE68A', flex: 1 },
            {
              type: 'box',
              layout: 'vertical',
              backgroundColor: '#F59E0B',
              cornerRadius: '4px',
              paddingStart: '6px',
              paddingEnd: '6px',
              paddingTop: '2px',
              paddingBottom: '2px',
              flex: 0,
              contents: [{ type: 'text', text: '期間限定', size: 'xxs', color: '#1E293B', weight: 'bold' }]
            }
          ]
        },
        { type: 'text', text: '🎄 專屬照片刮刮樂', size: 'lg', weight: 'bold', color: '#FFFFFF', margin: 'sm' }
      ]
    },
    body: {
      type: 'box',
      layout: 'vertical',
      spacing: 'sm',
      paddingAll: '16px',
      contents: [
        {
          type: 'text',
          text: '🎁 聖誕限定！上傳專屬照片或選內建聖誕插圖，做出會下雪、有音樂的刮刮樂送給朋友！',
          size: 'sm',
          weight: 'bold',
          color: '#991B1B',
          wrap: true
        },
        {
          type: 'text',
          text: '• 3 款聖誕刮刮漆（紅金／雪夜／松果綠）\n• 刮開瞬間彩帶特效 ＋ Jingle Bells 旋律\n• 一鍵分享 LINE 好友，點開直接刮\n• 🔒 隱私保護：上傳照片 7 天後自動刪除',
          size: 'xs',
          color: '#475569',
          wrap: true,
          margin: 'sm'
        }
      ]
    },
    footer: {
      type: 'box',
      layout: 'vertical',
      spacing: 'xs',
      paddingAll: '12px',
      contents: [
        {
          type: 'button',
          style: 'primary',
          color: '#DC2626',
          height: 'sm',
          action: {
            type: 'uri',
            label: '🎄 立即製作刮刮樂',
            uri: SCRATCH_CARD_LIFF_URL
          }
        },
        {
          type: 'text',
          text: '👉 向右滑動開啟 3D 像素校園與系統介紹',
          size: 'xxs',
          color: '#94A3B8',
          align: 'center',
          margin: 'xs'
        }
      ]
    }
  };
}

function replyScratchCardOnly_(replyToken) {
  const flexMessage = {
    type: 'flex',
    altText: '🎄 期間限定｜華爸的數位魔法・專屬照片刮刮樂',
    contents: buildScratchCardBubble_(),
    quickReply: {
      items: [
        { type: 'action', action: { type: 'uri', label: '🎄 立即製作刮刮樂', uri: SCRATCH_CARD_LIFF_URL } },
        { type: 'action', action: { type: 'uri', label: '🏫 開啟像素校園', uri: PORTAL_LIFF_URL } },
        { type: 'action', action: { type: 'message', label: '🔄 查看全部選單', text: '切換系統' } }
      ]
    }
  };
  UrlFetchApp.fetch('https://api.line.me/v2/bot/message/reply', {
    headers: {
      'Content-Type': 'application/json; charset=UTF-8',
      'Authorization': 'Bearer ' + LINE_ACCESS_TOKEN,
    },
    method: 'post',
    payload: JSON.stringify({ replyToken: replyToken, messages: [flexMessage] }),
    muteHttpExceptions: true
  });
}

function buildCoupleSyncBubble_() {
  return {
    type: 'bubble',
    size: 'kilo',
    header: {
      type: 'box',
      layout: 'vertical',
      backgroundColor: '#9D174D',
      paddingAll: '16px',
      contents: [
        {
          type: 'box',
          layout: 'horizontal',
          alignItems: 'center',
          contents: [
            { type: 'text', text: '✨ 華爸的數位魔法', weight: 'bold', size: 'md', color: '#FBCFE8', flex: 1 },
            {
              type: 'box',
              layout: 'vertical',
              backgroundColor: '#F472B6',
              cornerRadius: '4px',
              paddingStart: '6px',
              paddingEnd: '6px',
              paddingTop: '2px',
              paddingBottom: '2px',
              flex: 0,
              contents: [{ type: 'text', text: '雙人派對', size: 'xxs', color: '#FFFFFF', weight: 'bold' }]
            }
          ]
        },
        { type: 'text', text: '💘 雙人默契大考驗', size: 'lg', weight: 'bold', color: '#FFFFFF', margin: 'sm' }
      ]
    },
    body: {
      type: 'box',
      layout: 'vertical',
      spacing: 'sm',
      paddingAll: '16px',
      contents: [
        {
          type: 'text',
          text: '💍 夫妻、戀人、閨蜜、死黨都能玩！兩支手機即時連線測默契！',
          size: 'sm',
          weight: 'bold',
          color: '#9D174D',
          wrap: true
        },
        {
          type: 'text',
          text: '• 4 大關係主題一鍵切換（免下載安裝）\n• 免打字選擇題秒開玩 ＋ 自訂出題雙玩法\n• 一鍵透過 LINE 傳送邀請卡片給夥伴\n• 玫瑰金箔刮刮樂 ＋ 專屬紀念拍立得匯出',
          size: 'xs',
          color: '#475569',
          wrap: true,
          margin: 'sm'
        }
      ]
    },
    footer: {
      type: 'box',
      layout: 'vertical',
      spacing: 'xs',
      paddingAll: '12px',
      contents: [
        {
          type: 'button',
          style: 'primary',
          color: '#E11D48',
          height: 'sm',
          action: {
            type: 'uri',
            label: '💘 開始測驗默契',
            uri: COUPLE_GAME_LIFF_URL
          }
        },
        {
          type: 'text',
          text: '👉 向右滑動瀏覽各領域數位工具介紹',
          size: 'xxs',
          color: '#94A3B8',
          align: 'center',
          margin: 'xs'
        }
      ]
    }
  };
}

function replyCoupleSyncOnly_(replyToken) {
  const flexMessage = {
    type: 'flex',
    altText: '💘 雙人默契大考驗｜LINE 雙手機派對版',
    contents: buildCoupleSyncBubble_(),
    quickReply: {
      items: [
        { type: 'action', action: { type: 'uri', label: '💘 開始測驗默契', uri: COUPLE_GAME_LIFF_URL } },
        { type: 'action', action: { type: 'uri', label: '🏫 開啟像素校園', uri: PORTAL_LIFF_URL } },
        { type: 'action', action: { type: 'message', label: '🔄 查看全部選單', text: '切換系統' } }
      ]
    }
  };
  UrlFetchApp.fetch('https://api.line.me/v2/bot/message/reply', {
    headers: {
      'Content-Type': 'application/json; charset=UTF-8',
      'Authorization': 'Bearer ' + LINE_ACCESS_TOKEN,
    },
    method: 'post',
    payload: JSON.stringify({ replyToken: replyToken, messages: [flexMessage] }),
    muteHttpExceptions: true
  });
}

function buildPortalEntryBubble_() {
  if (CHRISTMAS_PORTAL_CARD) {
    return {
      type: 'bubble',
      size: 'kilo',
      header: {
        type: 'box',
        layout: 'vertical',
        backgroundColor: '#0B3B2E',
        paddingAll: '16px',
        contents: [
          {
            type: 'box',
            layout: 'horizontal',
            alignItems: 'center',
            contents: [
              { type: 'text', text: '🎅 華爸的數位工具', weight: 'bold', size: 'md', color: '#FDE68A', flex: 1 },
              {
                type: 'box',
                layout: 'vertical',
                backgroundColor: '#DC2626',
                cornerRadius: '4px',
                paddingStart: '6px',
                paddingEnd: '6px',
                paddingTop: '2px',
                paddingBottom: '2px',
                flex: 0,
                contents: [{ type: 'text', text: '聖誕限定', size: 'xxs', color: '#FEF3C7', weight: 'bold' }]
              }
            ]
          },
          { type: 'text', text: '❄️ 3D 聖誕雪夜校園', size: 'lg', weight: 'bold', color: '#FFFFFF', margin: 'sm' }
        ]
      },
      body: {
        type: 'box',
        layout: 'vertical',
        spacing: 'sm',
        paddingAll: '16px',
        contents: [
          {
            type: 'text',
            text: '✨ 期間限定雪夜降臨！用 LINE 直接開啟，戴上聖誕帽同逛飄雪校園！',
            size: 'sm',
            weight: 'bold',
            color: '#991B1B',
            wrap: true
          },
          {
            type: 'text',
            text: '• ❄️ 全校園 3D 飄雪 ＋ 廣場閃亮巨型聖誕樹\n• 🎅 全員戴像素聖誕帽 ＋ 聖誕表情氣泡\n• 🔔 敲鐘樓播放 8-bit《Jingle Bells》\n• 🏫 整合全套數位工具試用與許願池',
            size: 'xs',
            color: '#475569',
            wrap: true,
            margin: 'sm'
          }
        ]
      },
      footer: {
        type: 'box',
        layout: 'vertical',
        spacing: 'xs',
        paddingAll: '12px',
        contents: [
          {
            type: 'button',
            style: 'primary',
            color: '#15803D',
            height: 'sm',
            action: {
              type: 'uri',
              label: '❄️ 進入聖誕雪夜校園',
              uri: PORTAL_LIFF_URL
            }
          },
          {
            type: 'text',
            text: '👉 向右滑動可瀏覽各領域系統卡片',
            size: 'xxs',
            color: '#94A3B8',
            align: 'center',
            margin: 'xs'
          }
        ]
      }
    };
  }

  return {
    type: 'bubble',
    size: 'kilo',
    header: {
      type: 'box',
      layout: 'vertical',
      backgroundColor: '#0F172A',
      paddingAll: '16px',
      contents: [
        {
          type: 'box',
          layout: 'horizontal',
          alignItems: 'center',
          contents: [
            { type: 'text', text: '🏫 華爸的數位工具', weight: 'bold', size: 'md', color: '#FBBF24', flex: 1 },
            {
              type: 'box',
              layout: 'vertical',
              backgroundColor: '#10B981',
              cornerRadius: '4px',
              paddingStart: '6px',
              paddingEnd: '6px',
              paddingTop: '2px',
              paddingBottom: '2px',
              flex: 0,
              contents: [{ type: 'text', text: '入口網站', size: 'xxs', color: '#FFFFFF', weight: 'bold' }]
            }
          ]
        },
        { type: 'text', text: '3D 像素校園入口網', size: 'lg', weight: 'bold', color: '#FFFFFF', margin: 'sm' }
      ]
    },
    body: {
      type: 'box',
      layout: 'vertical',
      spacing: 'sm',
      paddingAll: '16px',
      contents: [
        {
          type: 'text',
          text: '✨ 提醒：請使用 LINE 直接點擊下方按鈕開啟，才能完整體驗互動功能喔！',
          size: 'sm',
          weight: 'bold',
          color: '#B45309',
          wrap: true
        },
        {
          type: 'text',
          text: '• 3D LINE 化身同逛校園＆表情氣泡\n• 全校上下課鐘聲同步＆跨裝置按讚\n• 工具許願池（支援完工 LINE 通知）\n• 整合全套系統試用與 GitHub 範本',
          size: 'xs',
          color: '#475569',
          wrap: true,
          margin: 'sm'
        }
      ]
    },
    footer: {
      type: 'box',
      layout: 'vertical',
      spacing: 'xs',
      paddingAll: '12px',
      contents: [
        {
          type: 'button',
          style: 'primary',
          color: '#06C755',
          height: 'sm',
          action: {
            type: 'uri',
            label: '🚀 開啟 3D 像素校園',
            uri: PORTAL_LIFF_URL
          }
        },
        {
          type: 'text',
          text: '👉 向右滑動可瀏覽各領域系統卡片',
          size: 'xxs',
          color: '#94A3B8',
          align: 'center',
          margin: 'xs'
        }
      ]
    }
  };
}

function buildZoneBubble_(zoneTitle, headerColor, badgeText, systemsChunk) {
  const buttons = systemsChunk.map(sys => ({
    type: 'button',
    style: 'secondary',
    height: 'sm',
    action: {
      type: 'message',
      label: sys.slice(0, 20),
      text: sys
    }
  }));

  return {
    type: 'bubble',
    size: 'kilo',
    header: {
      type: 'box',
      layout: 'vertical',
      backgroundColor: headerColor,
      paddingAll: '14px',
      contents: [
        { type: 'text', text: badgeText, size: 'xxs', color: '#E2E8F0', weight: 'bold' },
        { type: 'text', text: zoneTitle, size: 'md', weight: 'bold', color: '#FFFFFF', margin: 'xs' }
      ]
    },
    body: {
      type: 'box',
      layout: 'vertical',
      spacing: 'sm',
      paddingAll: '14px',
      contents: [
        {
          type: 'text',
          text: '點選下方系統查看「功能說明」、「操作注意事項」與「常見排雷 FAQ」：',
          size: 'xs',
          color: '#64748B',
          wrap: true
        },
        ...buttons
      ]
    }
  };
}

function buildContactAdminBubble_() {
  return {
    type: 'bubble',
    size: 'kilo',
    header: {
      type: 'box',
      layout: 'vertical',
      backgroundColor: '#334155',
      paddingAll: '14px',
      contents: [
        { type: 'text', text: 'CUSTOMER SERVICE', size: 'xxs', color: '#94A3B8', weight: 'bold' },
        { type: 'text', text: '📩 聯絡華爸／意見回饋', size: 'md', weight: 'bold', color: '#FFFFFF', margin: 'xs' }
      ]
    },
    body: {
      type: 'box',
      layout: 'vertical',
      spacing: 'sm',
      paddingAll: '16px',
      contents: [
        {
          type: 'text',
          text: '遇到工具操作問題、想許願新功能，或有研習分享／魔術表演邀約，歡迎直接留言給管理員（華爸）！',
          size: 'xs',
          color: '#475569',
          wrap: true
        }
      ]
    },
    footer: {
      type: 'box',
      layout: 'vertical',
      spacing: 'sm',
      paddingAll: '12px',
      contents: [
        {
          type: 'button',
          style: 'primary',
          color: '#2563EB',
          height: 'sm',
          action: {
            type: 'message',
            label: '📩 留言給管理員',
            text: '留言給管理員'
          }
        },
        {
          type: 'button',
          style: 'secondary',
          height: 'sm',
          action: {
            type: 'message',
            label: '📝 回饋與建議',
            text: '回饋與建議'
          }
        }
      ]
    }
  };
}

function replySystemMenu(replyToken, text, systems) {
  const cleanSystems = (systems || []).filter(s => s && s !== '留言給管理員' && s !== '回饋與建議');
  const zoneMeta = [
    { key: 'animation', title: '🧪 科學實驗室', color: '#0284C7', badge: 'SCIENCE LAB' },
    { key: 'interactive', title: '🎩 互動與課堂工具', color: '#7C3AED', badge: 'INTERACTIVE' },
    { key: 'teacher', title: '🏫 教師與班務工具', color: '#E11D48', badge: 'TEACHER TOOLS' },
    { key: 'admin', title: '🗂️ 行政與校務工具', color: '#059669', badge: 'ADMIN TOOLS' }
  ];

  const grouped = { animation: [], interactive: [], teacher: [], admin: [] };
  cleanSystems.forEach(sys => {
    const zoneKey = classifySystemZone_(sys);
    grouped[zoneKey].push(sys);
  });

  // 卡片排序：1. 入口網站 → 2. 季節活動（2026-12-25 到期自動切換） → 各領域系統 → 聯絡華爸
  const bubbles = [buildPortalEntryBubble_()];
  if (isChristmasEventActive_()) {
    bubbles.push(buildScratchCardBubble_());
  }
  bubbles.push(buildCoupleSyncBubble_());
  zoneMeta.forEach(z => {
    const list = grouped[z.key];
    for (let i = 0; i < list.length; i += 4) {
      if (bubbles.length >= 11) break; // 保留最後 1 張給聯絡管理員，總數不超過 LINE Carousel 上限 12 張
      const chunk = list.slice(i, i + 4);
      const partLabel = list.length > 4 ? `${z.title} (${Math.floor(i / 4) + 1})` : z.title;
      bubbles.push(buildZoneBubble_(partLabel, z.color, z.badge, chunk));
    }
  });
  bubbles.push(buildContactAdminBubble_());

  const flexMessage = {
    type: 'flex',
    altText: '華爸的數位工具｜huabamagic.com 工具入口與選單',
    contents: {
      type: 'carousel',
      contents: bubbles.slice(0, 12)
    },
    quickReply: {
      items: [
        { type: 'action', action: { type: 'uri', label: '🧰 工具入口', uri: OFFICIAL_PORTAL_URL } },
        { type: 'action', action: { type: 'message', label: '🆕 本週更新', text: '本週更新' } },
        { type: 'action', action: { type: 'message', label: '🌟 許願池', text: '許願池' } },
        { type: 'action', action: { type: 'message', label: '🎉 季節活動', text: '季節活動' } },
        { type: 'action', action: { type: 'message', label: '❓ 常見問題', text: '常見問題' } },
        { type: 'action', action: { type: 'message', label: '👨‍🏫 關於華爸', text: '關於華爸' } }
      ]
    }
  };

  const messages = text ? [{ type: 'text', text: text }, flexMessage] : [flexMessage];

  const res = UrlFetchApp.fetch('https://api.line.me/v2/bot/message/reply', {
    headers: {
      'Content-Type': 'application/json; charset=UTF-8',
      'Authorization': 'Bearer ' + LINE_ACCESS_TOKEN,
    },
    method: 'post',
    payload: JSON.stringify({ replyToken: replyToken, messages: messages }),
    muteHttpExceptions: true
  });

  // 若 Flex 格式意外被拒絕，記錄原因備查（LINE replyToken 單次有效，故記錄詳細錯誤以利排查）
  if (res.getResponseCode() !== 200) {
    Logger.log(`⚠️ replySystemMenu Flex 回覆失敗 (${res.getResponseCode()}): ${res.getContentText()}`);
  }
}

function replyQuickButtons(replyToken, text, buttonLabels, mediaUrl) {
  const items = buttonLabels.slice(0, 13).map(label => ({
    "type": "action",
    "action": { "type": "message", "label": label.slice(0, 20), "text": label }
  }));

  const messages = [{
    'type': 'text',
    'text': text
  }];

  if (mediaUrl && typeof mediaUrl === 'string' && mediaUrl.trim() !== "") {
    const urls = mediaUrl.match(/https?:\/\/[^\s,]+/g) || [];
    const imgUrl = urls.find(u => /\.(jpg|jpeg|png|webp)(\?.*)?$/i.test(u));
    const mp4Url = urls.find(u => u !== imgUrl);

    if (mp4Url && imgUrl) {
      messages.push({
        'type': 'video',
        'originalContentUrl': mp4Url.replace("http://", "https://"),
        'previewImageUrl': imgUrl.replace("http://", "https://")
      });
    } else if (imgUrl || urls.length > 0) {
      const secureUrl = (imgUrl || urls[0]).replace("http://", "https://");
      messages.push({
        'type': 'image',
        'originalContentUrl': secureUrl,
        'previewImageUrl': secureUrl
      });
    }
  }

  messages[messages.length - 1].quickReply = { 'items': items };

  UrlFetchApp.fetch('https://api.line.me/v2/bot/message/reply', {
    headers: {
      'Content-Type': 'application/json; charset=UTF-8',
      'Authorization': 'Bearer ' + LINE_ACCESS_TOKEN,
    },
    method: 'post',
    payload: JSON.stringify({ replyToken: replyToken, messages: messages }),
    muteHttpExceptions: true
  });
}

function sendQuickReply(replyToken, text, items) {
  UrlFetchApp.fetch('https://api.line.me/v2/bot/message/reply', {
    headers: {
      'Content-Type': 'application/json; charset=UTF-8',
      'Authorization': 'Bearer ' + LINE_ACCESS_TOKEN,
    },
    method: 'post',
    payload: JSON.stringify({
      replyToken: replyToken,
      messages: [{ type: 'text', text: text, quickReply: { items: items.slice(0, 13) } }]
    }),
    muteHttpExceptions: true
  });
}

function replyMessage(replyToken, text) {
  UrlFetchApp.fetch('https://api.line.me/v2/bot/message/reply', {
    headers: {
      'Content-Type': 'application/json; charset=UTF-8',
      'Authorization': 'Bearer ' + LINE_ACCESS_TOKEN,
    },
    method: 'post',
    payload: JSON.stringify({ replyToken: replyToken, messages: [{ type: 'text', text: text }] }),
    muteHttpExceptions: true
  });
}

function pushMessage(toUserId, text) {
  if (!toUserId) return;
  try {
    UrlFetchApp.fetch('https://api.line.me/v2/bot/message/push', {
      headers: {
        'Content-Type': 'application/json; charset=UTF-8',
        'Authorization': 'Bearer ' + LINE_ACCESS_TOKEN,
      },
      method: 'post',
      payload: JSON.stringify({ to: toUserId, messages: [{ type: 'text', text: text }] }),
      muteHttpExceptions: true
    });
  } catch (err) {
    Logger.log("pushMessage 異常: " + err.message);
  }
}

/**
 * 取得用戶稱呼（附帶 6 小時用戶快取）
 */
function getUserDisplayNameCached(userId) {
  if (!userId) return "老師";
  const userCache = CacheService.getUserCache();
  const cachedName = userCache.get('USER_NAME_' + userId);
  if (cachedName) return cachedName;

  try {
    const response = UrlFetchApp.fetch(`https://api.line.me/v2/bot/profile/${userId}`, {
      headers: { 'Authorization': 'Bearer ' + LINE_ACCESS_TOKEN },
      muteHttpExceptions: true
    });
    if (response.getResponseCode() === 200) {
      const profile = JSON.parse(response.getContentText());
      const name = profile.displayName || "老師";
      userCache.put('USER_NAME_' + userId, name, 21600); // 快取 6 小時
      return name;
    }
  } catch (e) {}

  return "老師";
}

// ============================================================
// 📊 通訊錄與對話記錄管理
// ============================================================

function registerOrUpdateUser(userId, userName) {
  if (!userId) return;
  try {
    const ss = getAppSpreadsheet();
    let sheet = ss.getSheetByName('Users');
    if (!sheet) {
      sheet = ss.insertSheet('Users');
      sheet.appendRow(['User ID', '顯示名稱', '角色/職稱', '最後互動時間', '客服模式', '加入時間']);
    } else if (sheet.getLastColumn() < 6) {
      if (sheet.getLastColumn() < 5) sheet.getRange(1, 5).setValue('客服模式');
      sheet.getRange(1, 6).setValue('加入時間');
    }

    const data = sheet.getDataRange().getValues();
    const nowStr = Utilities.formatDate(new Date(), "GMT+8", "yyyy-MM-dd HH:mm:ss");

    for (let i = 1; i < data.length; i++) {
      if (data[i][0] === userId) {
        sheet.getRange(i + 1, 4).setValue(nowStr);
        return;
      }
    }
    sheet.appendRow([userId, userName || '老師', '一般使用者', nowStr, 'BOT', nowStr]);
  } catch (e) {
    Logger.log("registerOrUpdateUser 略過: " + e.message);
  }
}

function logUserInteraction(userName, userId, currentSystem, message) {
  try {
    const ss = getAppSpreadsheet();
    let sheet = ss.getSheetByName('Logs');
    if (sheet) {
      const nowStr = Utilities.formatDate(new Date(), "GMT+8", "yyyy-MM-dd HH:mm:ss");
      sheet.appendRow([nowStr, userName, userId, currentSystem || '未選擇', message]);
    }
  } catch (e) {}
}

function getHumanModeMap_() {
  try {
    const raw = PropertiesService.getScriptProperties().getProperty(HUMAN_MODE_PROP_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return (parsed && typeof parsed === 'object') ? parsed : {};
  } catch (e) {
    return {};
  }
}

function saveHumanModeMap_(map) {
  const nowMs = Date.now();
  const pruned = {};
  Object.keys(map || {}).forEach(uid => {
    const rec = map[uid];
    if (rec && (nowMs - (rec.lastMsgAt || rec.enteredAt || 0)) < HUMAN_MODE_TIMEOUT_MS) {
      pruned[uid] = rec;
    }
  });
  PropertiesService.getScriptProperties().setProperty(HUMAN_MODE_PROP_KEY, JSON.stringify(pruned));
}

function syncUserHumanModeToSheet_(userId, isHuman, expireAtStr) {
  if (!userId) return;
  try {
    const ss = getAppSpreadsheet();
    const sheet = ss.getSheetByName('Users');
    if (!sheet) return;
    if (sheet.getLastColumn() < 5) {
      sheet.getRange(1, 5).setValue('客服模式');
    }
    const data = sheet.getDataRange().getValues();
    const statusText = isHuman ? `HUMAN (到期 ${expireAtStr})` : 'BOT';
    for (let i = 1; i < data.length; i++) {
      if (String(data[i][0] || '').trim() === userId) {
        sheet.getRange(i + 1, 5).setValue(statusText);
        return;
      }
    }
  } catch (e) {}
}

function isUserInHumanMode_(userId) {
  if (!userId) return false;
  const map = getHumanModeMap_();
  const rec = map[userId];
  if (!rec) return false;

  const lastAt = rec.lastMsgAt || rec.enteredAt || 0;
  if ((Date.now() - lastAt) >= HUMAN_MODE_TIMEOUT_MS) {
    setUserHumanMode_(userId, false, rec.displayName);
    return false;
  }
  return true;
}

function setUserHumanMode_(userId, enabled, displayName, currentSystem) {
  if (!userId) return;
  const lock = LockService.getScriptLock();
  let locked = false;
  try {
    locked = lock.tryLock(5000);
    const map = getHumanModeMap_();
    if (enabled) {
      const nowMs = Date.now();
      const prev = map[userId] || {};
      map[userId] = {
        enteredAt: prev.enteredAt || nowMs,
        lastMsgAt: nowMs,
        displayName: displayName || prev.displayName || '老師',
        system: currentSystem || prev.system || '未指定系統'
      };
      saveHumanModeMap_(map);
      const expireStr = Utilities.formatDate(new Date(nowMs + HUMAN_MODE_TIMEOUT_MS), "GMT+8", "MM/dd HH:mm");
      syncUserHumanModeToSheet_(userId, true, expireStr);
    } else if (map[userId]) {
      delete map[userId];
      saveHumanModeMap_(map);
      syncUserHumanModeToSheet_(userId, false, '');
    } else {
      syncUserHumanModeToSheet_(userId, false, '');
    }
  } catch (e) {
    Logger.log("setUserHumanMode_ 異常: " + e.message);
  } finally {
    if (locked) lock.releaseLock();
  }
}

function touchUserHumanMode_(userId, displayName, currentSystem) {
  if (!userId) return;
  setUserHumanMode_(userId, true, displayName, currentSystem);
}

function getActiveHumanModeListText_() {
  const map = getHumanModeMap_();
  const nowMs = Date.now();
  const active = [];
  Object.keys(map).forEach(uid => {
    const rec = map[uid];
    if (!rec) return;
    const lastAt = rec.lastMsgAt || rec.enteredAt || 0;
    const remainMs = HUMAN_MODE_TIMEOUT_MS - (nowMs - lastAt);
    if (remainMs > 0) {
      active.push({
        userId: uid,
        displayName: rec.displayName || '老師',
        system: rec.system || '未指定',
        remainHours: (remainMs / 3600000).toFixed(1),
        lastAtStr: Utilities.formatDate(new Date(lastAt), "GMT+8", "MM/dd HH:mm")
      });
    }
  });

  if (active.length === 0) {
    return "🤖 目前沒有處於「靜默真人模式」的使用者！\n所有好友皆由 AI 小幫手正常服務中。";
  }

  const lines = active.map((item, idx) =>
    `${idx + 1}. 👤 ${item.displayName}（${item.system}）\n   🕒 最後互動 ${item.lastAtStr}｜剩約 ${item.remainHours} 小時自動恢復\n   👉 結案:${item.displayName}`
  ).join('\n\n');

  return `🔇【靜默真人客服名單：共 ${active.length} 位】\n（以下用戶目前傳訊機器人不會自動回應）\n\n${lines}\n\n💡 輸入「結案:姓名」可提早恢復對方 AI 回覆。`;
}

function findUserIdByNameOrRole(targetNameOrRole) {
  const target = String(targetNameOrRole || '').trim().toLowerCase();
  if (!target) return null;

  // 1. 先查目前處於靜默真人模式的使用者（最常需要結案/回覆）
  const map = getHumanModeMap_();
  const mapKeys = Object.keys(map);
  for (let i = 0; i < mapKeys.length; i++) {
    const uid = mapKeys[i];
    const name = String((map[uid] && map[uid].displayName) || '').trim().toLowerCase();
    if (name && name === target) return uid;
  }
  for (let i = 0; i < mapKeys.length; i++) {
    const uid = mapKeys[i];
    const name = String((map[uid] && map[uid].displayName) || '').trim().toLowerCase();
    if (name && name.includes(target)) return uid;
  }

  // 2. 再查 Users 通訊錄（先精確比對，再部分比對）
  try {
    const ss = getAppSpreadsheet();
    const sheet = ss.getSheetByName('Users');
    if (sheet) {
      const data = sheet.getDataRange().getValues();
      for (let i = 1; i < data.length; i++) {
        const userId = String(data[i][0] || '').trim();
        const userName = String(data[i][1] || '').trim().toLowerCase();
        const role = String(data[i][2] || '').trim().toLowerCase();
        if (userId && (userName === target || role === target)) return userId;
      }
      for (let i = 1; i < data.length; i++) {
        const userId = String(data[i][0] || '').trim();
        const userName = String(data[i][1] || '').trim().toLowerCase();
        if (userId && userName && userName.includes(target)) return userId;
      }
    }

    // 3. 最後補查 AdminQueue 近期紀錄（避免未曾觸發 follow 的舊好友找不到）
    const qSheet = ss.getSheetByName(ADMIN_QUEUE_SHEET_NAME);
    if (qSheet && qSheet.getLastRow() > 1) {
      const qData = qSheet.getDataRange().getValues();
      for (let i = qData.length - 1; i >= 1; i--) {
        const uid = String(qData[i][2] || '').trim();
        const name = String(qData[i][3] || '').trim().toLowerCase();
        if (uid && name && (name === target || name.includes(target))) return uid;
      }
    }
  } catch (e) {}
  return null;
}

const ADMIN_QUEUE_SHEET_NAME = 'AdminQueue';
const ADMIN_QUEUE_HEADERS = ['紀錄時間', '類型', 'User ID', '發問者', '對應系統', '訊息內容', '判定/備註', '狀態', '寄送批次'];

function escapeHtml_(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function truncateText_(str, maxLen) {
  const clean = String(str == null ? '' : str).replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  return clean.slice(0, Math.max(1, maxLen - 1)) + '…';
}

function getOrCreateAdminQueueSheet_(ss) {
  let sheet = ss.getSheetByName(ADMIN_QUEUE_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(ADMIN_QUEUE_SHEET_NAME);
    sheet.appendRow(ADMIN_QUEUE_HEADERS);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, ADMIN_QUEUE_HEADERS.length)
      .setFontWeight('bold')
      .setBackground('#1e293b')
      .setFontColor('#ffffff');
  }
  return sheet;
}

/**
 * 記錄需要管理員處理的留言／AI轉達（不立即寄信，統一於每日 08:00 與 20:00 彙整寄送）
 */
function recordAdminNotice_(entry) {
  try {
    const ss = getAppSpreadsheet();
    const sheet = getOrCreateAdminQueueSheet_(ss);
    const timestamp = Utilities.formatDate(new Date(), "GMT+8", "yyyy/MM/dd HH:mm:ss");
    const sourceType = String(entry.sourceType || 'AI轉達').trim();
    const userId = String(entry.userId || '').trim();
    const userName = String(entry.userName || '未具名使用者').trim();
    const currentSystem = String(entry.currentSystem || '未指定系統').trim();
    const message = String(entry.message || '').trim();
    const reason = String(entry.reason || '').trim();

    sheet.appendRow([
      timestamp,
      sourceType,
      userId,
      userName,
      currentSystem,
      message,
      reason,
      'PENDING',
      ''
    ]);
  } catch (e) {
    Logger.log("recordAdminNotice_ 失敗: " + e.message);
  }
}

/**
 * 向後相容包裝：改為寫入待通知佇列，不再即時發信
 */
function sendAdminEmailNotice(userName, currentSystem, userMessage, reason, userId, sourceType) {
  recordAdminNotice_({
    userId: userId || '',
    userName: userName,
    currentSystem: currentSystem,
    message: userMessage,
    reason: reason || '',
    sourceType: sourceType || 'AI轉達'
  });
}

/**
 * 取得目前尚未寄送的待處理項目（依列號附帶）
 */
function getPendingAdminNotices_(sheet) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  const rows = sheet.getRange(2, 1, lastRow - 1, ADMIN_QUEUE_HEADERS.length).getValues();
  const pending = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const status = String(row[7] || '').trim().toUpperCase();
    if (status !== 'PENDING') continue;
    pending.push({
      rowNumber: i + 2,
      timestamp: row[0] instanceof Date
        ? Utilities.formatDate(row[0], "GMT+8", "yyyy/MM/dd HH:mm:ss")
        : String(row[0] || '').trim(),
      sourceType: String(row[1] || 'AI轉達').trim(),
      userId: String(row[2] || '').trim(),
      userName: String(row[3] || '未具名使用者').trim(),
      currentSystem: String(row[4] || '未指定系統').trim(),
      message: String(row[5] || '').trim(),
      reason: String(row[6] || '').trim()
    });
  }
  return pending;
}

/**
 * LINE 管理員指令：查看目前累積的待處理留言摘要
 */
function getAdminDigestPreviewText_() {
  try {
    const ss = getAppSpreadsheet();
    const sheet = getOrCreateAdminQueueSheet_(ss);
    const pending = getPendingAdminNotices_(sheet);
    if (pending.length === 0) {
      return "📭 目前沒有待處理的管理員通知！\n（每日 08:00、20:00 有新增才會寄送彙整報告）";
    }
    const directCount = pending.filter(x => x.sourceType === '主動留言').length;
    const aiCount = pending.length - directCount;
    const latest = pending.slice(-5).reverse().map((item, idx) => {
      const icon = item.sourceType === '主動留言' ? '🔴' : '🟡';
      const shortTime = item.timestamp.slice(5, 16);
      return `${idx + 1}. ${icon} [${shortTime}] ${item.userName}（${item.currentSystem}）\n   👉 ${truncateText_(item.message, 45)}`;
    }).join('\n');

    return `📬【待處理管理員通知：共 ${pending.length} 則】\n` +
      `🔴 主動留言：${directCount} 則 ｜ 🟡 AI 轉達：${aiCount} 則\n\n` +
      `最新重點：\n${latest}\n\n` +
      `💡 輸入「立即彙整」可立刻寄送統整信件；或等 08:00 / 20:00 自動寄出。`;
  } catch (e) {
    return `❌ 讀取待處理清單失敗：${e.message}`;
  }
}

/**
 * 每日 08:00 與 20:00 定時觸發（亦可手動呼叫）：彙整所有 PENDING 通知並寄出易讀預覽報告
 */
function sendScheduledAdminDigest(triggerOrOptions) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    return { sent: false, count: 0, message: '⏳ 另有彙整作業執行中，請稍後再試。' };
  }

  try {
    if (!ADMIN_EMAIL || ADMIN_EMAIL.includes('example.com')) {
      return { sent: false, count: 0, message: '⚠️ 尚未設定有效的 ADMIN_EMAIL，無法寄送日報。' };
    }

    const now = new Date();
    const hourNum = parseInt(Utilities.formatDate(now, "GMT+8", "H"), 10);
    const isManual = Boolean(triggerOrOptions && triggerOrOptions.manual === true);

    // 每日 20:00 自動時段一併於 LINE Bot 推送今日營運彙整日報（每日至多一次）
    if (!isManual && hourNum >= 18) {
      maybeSendDailyLineReportOnceToday_();
    }

    const ss = getAppSpreadsheet();
    const sheet = getOrCreateAdminQueueSheet_(ss);
    const pending = getPendingAdminNotices_(sheet);

    if (pending.length === 0) {
      Logger.log('📭 本時段無待處理的管理員通知，略過寄信。');
      return { sent: false, count: 0, message: '📭 目前沒有待處理的留言或轉達事項，無需寄信。' };
    }

    const sentAtStr = Utilities.formatDate(now, "GMT+8", "yyyy/MM/dd HH:mm:ss");
    const shortDateStr = Utilities.formatDate(now, "GMT+8", "MM/dd");
    const slotTag = isManual ? '即時彙整' : (hourNum < 14 ? '08:00 早報' : '20:00 晚報');

    // 主動留言優先排在前面，其次依時間排序
    const sorted = pending.slice().sort((a, b) => {
      const pa = a.sourceType === '主動留言' ? 0 : 1;
      const pb = b.sourceType === '主動留言' ? 0 : 1;
      if (pa !== pb) return pa - pb;
      return a.timestamp.localeCompare(b.timestamp);
    });

    const directItems = sorted.filter(x => x.sourceType === '主動留言');
    const aiItems = sorted.filter(x => x.sourceType !== '主動留言');

    // 系統分佈統計
    const sysCounts = {};
    sorted.forEach(item => {
      const key = item.currentSystem || '未指定系統';
      sysCounts[key] = (sysCounts[key] || 0) + 1;
    });
    const sysSummaryParts = Object.keys(sysCounts)
      .sort((a, b) => sysCounts[b] - sysCounts[a])
      .map(k => `${k} ×${sysCounts[k]}`);

    const firstTime = pending[0].timestamp;
    const lastTime = pending[pending.length - 1].timestamp;

    // 讓收件匣清單第一眼就看到重點
    const subject = `【華爸 LINE Bot ${shortDateStr} ${slotTag}】共 ${pending.length} 則（主動留言 ${directItems.length}｜AI轉達 ${aiItems.length}）`;
    const preheaderItems = sorted.slice(0, 3).map(item =>
      `${item.userName}(${item.currentSystem}): ${truncateText_(item.message, 24)}`
    ).join(' ｜ ');
    const preheaderText = `重點速覽：${preheaderItems}`;

    // 1. 純文字版（備援與純文字預覽）
    const plainQuickLines = sorted.map((item, idx) => {
      const tag = item.sourceType === '主動留言' ? '[主動留言]' : '[AI轉達]';
      return `${idx + 1}. ${tag} ${item.userName}｜${item.currentSystem}｜${truncateText_(item.message, 50)}`;
    }).join('\n');

    const plainDetailLines = sorted.map((item, idx) => {
      return [
        `#${idx + 1} [${item.sourceType}] ${item.userName}（${item.currentSystem}）`,
        `時間：${item.timestamp}`,
        `內容：${item.message}`,
        item.reason ? `備註：${item.reason}` : '',
        `LINE 快速回覆指令：回覆:${item.userName}:`
      ].filter(Boolean).join('\n');
    }).join('\n\n----------------------------------------\n\n');

    const plainBody =
      `${preheaderText}\n\n` +
      `========================================\n` +
      `華爸的數位魔法 LINE Bot — ${slotTag} (${sentAtStr})\n` +
      `待處理總數：${pending.length} 則（主動留言 ${directItems.length}｜AI轉達 ${aiItems.length}）\n` +
      `涉及系統：${sysSummaryParts.join('、')}\n` +
      `累積區間：${firstTime} ～ ${lastTime}\n` +
      `========================================\n\n` +
      `【⚡ 快速重點總覽】\n${plainQuickLines}\n\n` +
      `【📋 完整明細】\n${plainDetailLines}\n\n` +
      `試算表紀錄：https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/edit\n`;

    // 2. 高可讀性 HTML 版（手機 / Gmail 預覽友善、一眼看重點）
    const sysPillsHtml = Object.keys(sysCounts)
      .sort((a, b) => sysCounts[b] - sysCounts[a])
      .map(k => `<span style="display:inline-block;background:#e2e8f0;color:#1e293b;border-radius:999px;padding:3px 10px;font-size:12px;font-weight:700;margin:2px 4px 2px 0;">${escapeHtml_(k)} (${sysCounts[k]})</span>`)
      .join('');

    const quickRowsHtml = sorted.map((item, idx) => {
      const isDirect = item.sourceType === '主動留言';
      const badgeBg = isDirect ? '#fee2e2' : '#fef3c7';
      const badgeColor = isDirect ? '#b91c1c' : '#92400e';
      const badgeLabel = isDirect ? '主動留言' : 'AI轉達';
      const shortTime = item.timestamp.slice(5, 16);
      const rowBg = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
      return `<tr style="background:${rowBg};border-bottom:1px solid #e2e8f0;">
        <td style="padding:8px 6px;font-size:12px;color:#64748b;vertical-align:top;white-space:nowrap;">#${idx + 1}</td>
        <td style="padding:8px 6px;vertical-align:top;white-space:nowrap;">
          <span style="display:inline-block;background:${badgeBg};color:${badgeColor};padding:2px 7px;border-radius:4px;font-size:11px;font-weight:700;">${badgeLabel}</span>
          <div style="font-size:11px;color:#64748b;margin-top:2px;">${escapeHtml_(shortTime)}</div>
        </td>
        <td style="padding:8px 6px;font-size:13px;color:#0f172a;vertical-align:top;">
          <div style="font-weight:700;">${escapeHtml_(item.userName)} <span style="font-weight:400;color:#475569;">(${escapeHtml_(item.currentSystem)})</span></div>
          <div style="color:#334155;margin-top:2px;line-height:1.4;">${escapeHtml_(truncateText_(item.message, 52))}</div>
        </td>
      </tr>`;
    }).join('');

    const renderCardsHtml = (items) => items.map(item => {
      const isDirect = item.sourceType === '主動留言';
      const borderColor = isDirect ? '#ef4444' : '#f59e0b';
      const tagBg = isDirect ? '#fef2f2' : '#fffbeb';
      const tagColor = isDirect ? '#b91c1c' : '#b45309';
      const replyCmd = `回覆:${item.userName}:`;
      return `<div style="border:1px solid #cbd5e1;border-left:5px solid ${borderColor};border-radius:8px;padding:12px 14px;margin-bottom:10px;background:#ffffff;">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;margin-bottom:6px;">
          <span style="background:${tagBg};color:${tagColor};padding:2px 8px;border-radius:4px;font-size:11px;font-weight:700;">${escapeHtml_(item.sourceType)}</span>
          <span style="font-size:12px;color:#64748b;">⏰ ${escapeHtml_(item.timestamp)}</span>
        </div>
        <div style="font-size:14px;font-weight:700;color:#0f172a;margin-bottom:6px;">
          👤 ${escapeHtml_(item.userName)} &nbsp;｜&nbsp; 💻 ${escapeHtml_(item.currentSystem)}
        </div>
        <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:10px;font-size:14px;color:#1e293b;line-height:1.55;white-space:pre-wrap;">${escapeHtml_(item.message)}</div>
        ${item.reason ? `<div style="margin-top:6px;font-size:12px;color:#64748b;">📌 來源備註：${escapeHtml_(item.reason)}</div>` : ''}
        <div style="margin-top:8px;font-size:12px;color:#475569;line-height:1.8;">
          💬 回覆：<code style="background:#f1f5f9;padding:2px 6px;border-radius:4px;color:#0f172a;border:1px solid #cbd5e1;">${escapeHtml_(replyCmd)}</code>
          ${isDirect ? `&nbsp;｜&nbsp; 🔓 恢復AI：<code style="background:#f1f5f9;padding:2px 6px;border-radius:4px;color:#0f172a;border:1px solid #cbd5e1;">結案:${escapeHtml_(item.userName)}</code>` : ''}
        </div>
      </div>`;
    }).join('');

    const htmlBody = `<!DOCTYPE html>
<html>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','Microsoft JhengHei',sans-serif;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml_(preheaderText)}</div>
  <div style="max-width:680px;margin:0 auto;padding:16px 10px;">
    <div style="background:#0f172a;color:#ffffff;border-radius:10px 10px 0 0;padding:16px 18px;">
      <div style="font-size:12px;color:#94a3b8;font-weight:700;">華爸的數位魔法 LINE Bot 自動統整</div>
      <div style="font-size:20px;font-weight:800;margin-top:4px;">📬 ${escapeHtml_(shortDateStr)} ${escapeHtml_(slotTag)}（共 ${pending.length} 則待處理）</div>
      <div style="font-size:12px;color:#cbd5e1;margin-top:4px;">累積區間：${escapeHtml_(firstTime)} ～ ${escapeHtml_(lastTime)}</div>
    </div>

    <div style="background:#ffffff;padding:16px 18px;border:1px solid #cbd5e1;border-top:none;border-radius:0 0 10px 10px;">
      <!-- 重點數字 KPI -->
      <table role="presentation" style="width:100%;border-collapse:separate;border-spacing:8px 0;margin:0 -8px 12px -8px;">
        <tr>
          <td style="width:33%;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:10px;text-align:center;">
            <div style="font-size:11px;color:#64748b;font-weight:700;">待處理總計</div>
            <div style="font-size:22px;font-weight:800;color:#0f172a;">${pending.length}</div>
          </td>
          <td style="width:33%;background:#fef2f2;border:1px solid #fecaca;border-radius:8px;padding:10px;text-align:center;">
            <div style="font-size:11px;color:#b91c1c;font-weight:700;">🔴 主動留言</div>
            <div style="font-size:22px;font-weight:800;color:#b91c1c;">${directItems.length}</div>
          </td>
          <td style="width:33%;background:#fffbeb;border:1px solid #fde68a;border-radius:8px;padding:10px;text-align:center;">
            <div style="font-size:11px;color:#b45309;font-weight:700;">🟡 AI 轉達</div>
            <div style="font-size:22px;font-weight:800;color:#b45309;">${aiItems.length}</div>
          </td>
        </tr>
      </table>

      <div style="margin-bottom:14px;">
        <div style="font-size:12px;font-weight:700;color:#475569;margin-bottom:4px;">🏷️ 涉及系統分佈：</div>
        ${sysPillsHtml}
      </div>

      <!-- 3 秒重點速覽表 -->
      <div style="margin-bottom:18px;">
        <div style="font-size:14px;font-weight:800;color:#0f172a;margin-bottom:8px;">⚡ 快速重點總覽（3 秒掌握全部）</div>
        <table role="presentation" style="width:100%;border-collapse:collapse;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;">
          <thead>
            <tr style="background:#f1f5f9;border-bottom:2px solid #cbd5e1;text-align:left;">
              <th style="padding:7px 6px;font-size:11px;color:#475569;">#</th>
              <th style="padding:7px 6px;font-size:11px;color:#475569;">類型／時間</th>
              <th style="padding:7px 6px;font-size:11px;color:#475569;">發問者（系統）＆ 重點摘要</th>
            </tr>
          </thead>
          <tbody>${quickRowsHtml}</tbody>
        </table>
      </div>

      ${directItems.length > 0 ? `<div style="margin-bottom:16px;">
        <div style="font-size:14px;font-weight:800;color:#b91c1c;margin-bottom:8px;">🔴 使用者主動留言給管理員（${directItems.length} 則）</div>
        ${renderCardsHtml(directItems)}
      </div>` : ''}

      ${aiItems.length > 0 ? `<div style="margin-bottom:16px;">
        <div style="font-size:14px;font-weight:800;color:#b45309;margin-bottom:8px;">🟡 AI 找不到解答／系統轉達（${aiItems.length} 則）</div>
        ${renderCardsHtml(aiItems)}
      </div>` : ''}

      <div style="border-top:1px solid #e2e8f0;padding-top:12px;font-size:12px;color:#64748b;display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;">
        <span>📋 <a href="https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/edit" style="color:#2563eb;text-decoration:none;font-weight:700;">開啟 Google 試算表後台 (AdminQueue)</a></span>
        <span>🏫 <a href="${PORTAL_WEB_URL}" style="color:#2563eb;text-decoration:none;font-weight:700;">開啟 3D 數位工具入口</a></span>
      </div>
    </div>
  </div>
</body>
</html>`;

    MailApp.sendEmail({
      to: ADMIN_EMAIL,
      subject: subject,
      body: plainBody,
      htmlBody: htmlBody
    });

    // 寄信成功後才逐筆標記為 SENT 與寄送批次時間
    pending.forEach(item => {
      sheet.getRange(item.rowNumber, 8, 1, 2).setValues([['SENT', sentAtStr]]);
    });
    SpreadsheetApp.flush();

    Logger.log(`✅ 已寄送管理員彙整日報 (${slotTag})，共 ${pending.length} 則。`);
    return {
      sent: true,
      count: pending.length,
      message: `✅ 已成功寄出管理員彙整報告（${slotTag}），共統整 ${pending.length} 則（主動留言 ${directItems.length}｜AI 轉達 ${aiItems.length}）至 ${ADMIN_EMAIL}！`
    };
  } catch (e) {
    Logger.log("sendScheduledAdminDigest 失敗: " + e.message);
    return { sent: false, count: 0, message: `❌ 寄送管理員彙整報告失敗：${e.message}` };
  } finally {
    lock.releaseLock();
  }
}

/**
 * 設定每日 08:00 與 20:00 (Asia/Taipei) 自動寄送管理員統整報告觸發器（可重複安全執行，不會重複建立）
 */
function setupAdminDigestTriggers() {
  try {
    const existing = ScriptApp.getProjectTriggers();
    existing.forEach(t => {
      const fn = t.getHandlerFunction();
      if (fn === 'sendScheduledAdminDigest' || fn === 'sendWorksDailyLineReport') {
        ScriptApp.deleteTrigger(t);
      }
    });

    // 08:00 Email 留言早報（有待處理才寄）
    ScriptApp.newTrigger('sendScheduledAdminDigest')
      .timeBased()
      .everyDays(1)
      .atHour(8)
      .nearMinute(0)
      .inTimezone('Asia/Taipei')
      .create();

    // 20:00 每日整合營運報告 Email（單封信整合全站＋客服＋作品＋月成效，不消耗 LINE 推播額度）
    ScriptApp.newTrigger('sendScheduledAdminDigest')
      .timeBased()
      .everyDays(1)
      .atHour(20)
      .nearMinute(0)
      .inTimezone('Asia/Taipei')
      .create();

    return "✅ 已建立每日 Email 自動排程（台灣時間，0 LINE 推播額度消耗）！\n• 08:00：Email 留言早報（有待處理才寄）\n• 20:00：單封整合營運日報 Email（主站＋Bot客服＋作品＋成效）＋ 待處理留言晚報";
  } catch (e) {
    Logger.log("setupAdminDigestTriggers 失敗: " + e.message);
    return `❌ 建立排程失敗：${e.message}\n💡 若為首次使用觸發器權限，請於 Google 試算表點選上方選單「🚀 LINE Bot 工具 → ⏰ 設定每日 08:00 / 20:00 彙整排程」完成一次授權。`;
  }
}

const APP_DAILY_STATS_SHEET_NAME = 'AppDailyStats';

function getOrCreateAppDailyStatsSheet_(ss) {
  let sheet = ss.getSheetByName(APP_DAILY_STATS_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(APP_DAILY_STATS_SHEET_NAME);
    sheet.appendRow(['日期', '專案代碼', '開啟人次', '互動次數', '熱門項目JSON']);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

/**
 * 接收外部專案（couple_game / physics_portal）輕量統計事件
 */
function handleTrackAppEvent_(data) {
  try {
    const app = String(data.app || '').trim().slice(0, 40);
    const ev = String(data.event || 'visit').trim().toLowerCase();
    const label = String(data.label || '').trim().slice(0, 50);
    if (!app) return { status: 'error', message: 'missing app' };

    const todayStr = Utilities.formatDate(new Date(), "Asia/Taipei", "yyyy-MM-dd");
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(3000)) return { status: 'ok', throttled: true };
    try {
      const ss = getAppSpreadsheet();
      const sheet = getOrCreateAppDailyStatsSheet_(ss);
      const lastRow = sheet.getLastRow();
      let targetRow = -1;
      let visits = 0;
      let actions = 0;
      let topMap = {};

      if (lastRow >= 2) {
        const scanStart = Math.max(2, lastRow - 30);
        const vals = sheet.getRange(scanStart, 1, lastRow - scanStart + 1, 5).getValues();
        for (let i = vals.length - 1; i >= 0; i--) {
          if (formatDateYmd_(vals[i][0]) === todayStr && String(vals[i][1] || '').trim() === app) {
            targetRow = scanStart + i;
            visits = parseInt(vals[i][2], 10) || 0;
            actions = parseInt(vals[i][3], 10) || 0;
            try {
              const parsed = JSON.parse(String(vals[i][4] || '{}'));
              if (parsed && typeof parsed === 'object') topMap = parsed;
            } catch (e) {}
            break;
          }
        }
      }

      if (ev === 'visit') {
        visits += 1;
      } else {
        actions += 1;
        if (label) {
          topMap[label] = (topMap[label] || 0) + 1;
        }
      }

      const topJson = JSON.stringify(topMap);
      if (targetRow === -1) {
        sheet.appendRow([todayStr, app, visits, actions, topJson]);
      } else {
        sheet.getRange(targetRow, 3, 1, 3).setValues([[visits, actions, topJson]]);
      }
      return { status: 'ok', app: app, visits: visits, actions: actions };
    } finally {
      lock.releaseLock();
    }
  } catch (e) {
    Logger.log("handleTrackAppEvent_ 略過: " + e.message);
    return { status: 'error', message: e.message };
  }
}

function readAppDailyStats_(ss, appCode, targetYmd) {
  let todayVisits = 0, todayActions = 0, totalVisits = 0, totalActions = 0;
  let todayTopMap = {};
  const sheet = ss.getSheetByName(APP_DAILY_STATS_SHEET_NAME);
  if (!sheet || sheet.getLastRow() < 2) {
    return { todayVisits, todayActions, totalVisits, totalActions, topItems: [] };
  }
  const data = sheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][1] || '').trim() !== appCode) continue;
    const v = parseInt(data[i][2], 10) || 0;
    const a = parseInt(data[i][3], 10) || 0;
    totalVisits += v;
    totalActions += a;
    if (formatDateYmd_(data[i][0]) === targetYmd) {
      todayVisits += v;
      todayActions += a;
      try {
        const parsed = JSON.parse(String(data[i][4] || '{}'));
        if (parsed && typeof parsed === 'object') {
          Object.keys(parsed).forEach(k => {
            todayTopMap[k] = (todayTopMap[k] || 0) + (parseInt(parsed[k], 10) || 0);
          });
        }
      } catch (e) {}
    }
  }
  const topItems = Object.keys(todayTopMap)
    .sort((a, b) => todayTopMap[b] - todayTopMap[a])
    .slice(0, 3)
    .map(k => ({ name: k, count: todayTopMap[k] }));
  return { todayVisits, todayActions, totalVisits, totalActions, topItems };
}

const PORTAL_DAILY_SHEET_NAME = 'PortalDaily';
const PORTAL_PROJECT_NAMES = {
  'hwaba-principal': '華爸校長 (邀約與客服)',
  'physics-tracker': '物理運動軌跡分析大屏',
  'physics-portal': '物理互動動畫教學大廳',
  'screen-remote': '大屏無線投屏助手',
  'classroom-swiss-battle-platform': '課堂即時多人對戰平台',
  'live-stage-interact': '千人現場即時互動系統',
  'Scoring-system': 'AI 雙軌成績管理系統',
  'screenclassmanagement': '智慧大屏班務系統',
  'ClassLineBot': '導師自動回覆機器人',
  'linebot-shcool-notifier': '學校召集人通報秘書',
  'liff-checkin': 'QRcode 秒開簽到系統',
  'SmartEquipmentLoanSystem': '智慧型器材借閱管理系統',
  'gas-exam-invigilation-system': '學校段考與監考智慧管理系統'
};

function formatDateYmd_(val) {
  if (!val) return '';
  if (val instanceof Date) {
    return Utilities.formatDate(val, "Asia/Taipei", "yyyy-MM-dd");
  }
  const s = String(val).trim();
  const m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (m) {
    return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  }
  return '';
}

function getOrCreatePortalDailySheet_(ss) {
  let sheet = ss.getSheetByName(PORTAL_DAILY_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(PORTAL_DAILY_SHEET_NAME);
    sheet.appendRow(['日期', '網頁開啟人次', 'LIFF登入不重複人數', 'LIFF用戶ID清單']);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

/**
 * 輕量記錄入口網站每日網頁開啟人次與 LINE LIFF 不重複登入數
 */
function recordPortalDailyVisit_(eventType, userId) {
  try {
    const todayStr = Utilities.formatDate(new Date(), "Asia/Taipei", "yyyy-MM-dd");
    const uid = String(userId || '').trim();
    const cache = CacheService.getScriptCache();

    if (eventType === 'liff') {
      if (!uid) return;
      const cacheKey = `PD_LIFF_${todayStr}_${uid}`;
      if (cache.get(cacheKey)) return; // 當日已記錄過該用戶
      cache.put(cacheKey, '1', 21600);
    }

    const lock = LockService.getScriptLock();
    if (!lock.tryLock(3000)) return;
    try {
      const ss = getAppSpreadsheet();
      const sheet = getOrCreatePortalDailySheet_(ss);
      const lastRow = sheet.getLastRow();
      let targetRow = -1;
      let webOpens = 0;
      let liffIds = [];

      if (lastRow >= 2) {
        const lastRowVals = sheet.getRange(lastRow, 1, 1, 4).getValues()[0];
        if (formatDateYmd_(lastRowVals[0]) === todayStr) {
          targetRow = lastRow;
          webOpens = parseInt(lastRowVals[1], 10) || 0;
          try {
            const parsed = JSON.parse(String(lastRowVals[3] || '[]'));
            if (Array.isArray(parsed)) liffIds = parsed;
          } catch (e) {}
        } else {
          const allDates = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
          for (let i = allDates.length - 1; i >= 0; i--) {
            if (formatDateYmd_(allDates[i][0]) === todayStr) {
              targetRow = i + 2;
              const vals = sheet.getRange(targetRow, 1, 1, 4).getValues()[0];
              webOpens = parseInt(vals[1], 10) || 0;
              try {
                const parsed = JSON.parse(String(vals[3] || '[]'));
                if (Array.isArray(parsed)) liffIds = parsed;
              } catch (e) {}
              break;
            }
          }
        }
      }

      if (eventType === 'web') {
        webOpens += 1;
      } else if (eventType === 'liff' && uid && !liffIds.includes(uid)) {
        liffIds.push(uid);
      }

      if (targetRow === -1) {
        sheet.appendRow([todayStr, webOpens, liffIds.length, JSON.stringify(liffIds)]);
      } else {
        sheet.getRange(targetRow, 2, 1, 3).setValues([[webOpens, liffIds.length, JSON.stringify(liffIds)]]);
      }
    } finally {
      lock.releaseLock();
    }
  } catch (e) {
    Logger.log("recordPortalDailyVisit_ 略過: " + e.message);
  }
}

/**
 * 讀取「專屬照片刮刮樂」GAS 統計 API（?action=stats&days=7）
 */
function fetchScratchCardStats_(syncSheet) {
  if (!SCRATCH_CARD_GAS_API_URL) return null;
  try {
    const url = `${SCRATCH_CARD_GAS_API_URL}?action=stats&days=7${syncSheet ? '&sync=1' : ''}`;
    const res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) return null;
    const data = JSON.parse(res.getContentText());
    return (data && data.ok) ? data : null;
  } catch (e) {
    Logger.log("fetchScratchCardStats_ 略過: " + e.message);
    return null;
  }
}

/**
 * 彙整入口網站 + 刮刮樂 + LINE Bot 每日數據並產生 LINE 報告文案
 */
function collectCoreDailyMetrics_(targetYmd) {
  const todayStr = targetYmd || Utilities.formatDate(new Date(), "Asia/Taipei", "yyyy-MM-dd");
  const ss = getAppSpreadsheet();

  let webOpens = 0, liffUniqueCount = 0;
  const pdSheet = ss.getSheetByName(PORTAL_DAILY_SHEET_NAME);
  if (pdSheet && pdSheet.getLastRow() >= 2) {
    const pdData = pdSheet.getDataRange().getValues();
    for (let i = pdData.length - 1; i >= 1; i--) {
      if (formatDateYmd_(pdData[i][0]) === todayStr) {
        webOpens = parseInt(pdData[i][1], 10) || 0;
        liffUniqueCount = parseInt(pdData[i][2], 10) || 0;
        break;
      }
    }
  }

  const projectNameMap = Object.assign({}, PORTAL_PROJECT_NAMES);
  const pSheet = ss.getSheetByName('Projects');
  if (pSheet && pSheet.getLastRow() >= 2) {
    const pData = pSheet.getDataRange().getValues();
    for (let i = 1; i < pData.length; i++) {
      const pid = String(pData[i][0] || '').trim();
      const pname = String(pData[i][1] || '').trim();
      if (pid && pname) projectNameMap[pid] = pname;
    }
  }

  let totalLikes = 0;
  const likeList = [];
  const kSheet = ss.getSheetByName('Likes');
  if (kSheet && kSheet.getLastRow() >= 2) {
    const kData = kSheet.getDataRange().getValues();
    for (let i = 1; i < kData.length; i++) {
      const pid = String(kData[i][0] || '').trim();
      const cnt = parseInt(kData[i][1], 10) || 0;
      if (!pid) continue;
      totalLikes += cnt;
      likeList.push({ id: pid, name: projectNameMap[pid] || pid, count: cnt });
    }
  }
  likeList.sort((a, b) => b.count - a.count);

  let todayLikesCount = 0;
  const ulSheet = ss.getSheetByName('UserLikes');
  if (ulSheet && ulSheet.getLastRow() >= 2) {
    const ulData = ulSheet.getDataRange().getValues();
    for (let i = 1; i < ulData.length; i++) {
      if (formatDateYmd_(ulData[i][2]) === todayStr) todayLikesCount++;
    }
  }

  let todayWishesCount = 0;
  const wSheet = ss.getSheetByName('Wishes');
  if (wSheet && wSheet.getLastRow() >= 2) {
    const wData = wSheet.getDataRange().getValues();
    for (let i = 1; i < wData.length; i++) {
      if (formatDateYmd_(wData[i][0]) === todayStr) todayWishesCount++;
    }
  }

  let totalUsers = 0, todayNewUsers = 0;
  const uSheet = ss.getSheetByName('Users');
  if (uSheet && uSheet.getLastRow() >= 2) {
    const uData = uSheet.getDataRange().getValues();
    totalUsers = uData.length - 1;
    for (let i = 1; i < uData.length; i++) {
      if (formatDateYmd_(uData[i][5]) === todayStr) todayNewUsers++;
    }
  }

  let todayLogsCount = 0;
  const todayActiveUserSet = {};
  const lSheet = ss.getSheetByName('Logs');
  if (lSheet && lSheet.getLastRow() >= 2) {
    const lData = lSheet.getDataRange().getValues();
    for (let i = 1; i < lData.length; i++) {
      if (formatDateYmd_(lData[i][0]) === todayStr) {
        todayLogsCount++;
        const uid = String(lData[i][2] || '').trim();
        if (uid) todayActiveUserSet[uid] = true;
      }
    }
  }

  const todayMsgs = [];
  let pendingCount = 0;
  const qSheet = ss.getSheetByName(ADMIN_QUEUE_SHEET_NAME);
  if (qSheet && qSheet.getLastRow() >= 2) {
    const qData = qSheet.getDataRange().getValues();
    for (let i = 1; i < qData.length; i++) {
      const status = String(qData[i][7] || '').trim().toUpperCase();
      if (status === 'PENDING') pendingCount++;
      if (formatDateYmd_(qData[i][0]) === todayStr) {
        todayMsgs.push({
          sourceType: String(qData[i][1] || 'AI轉達').trim(),
          userName: String(qData[i][3] || '老師').trim(),
          system: String(qData[i][4] || '未指定').trim(),
          message: String(qData[i][5] || '').trim()
        });
      }
    }
  }

  return {
    todayStr,
    todaySlash: todayStr.replace(/-/g, '/'),
    webOpens,
    liffUniqueCount,
    totalLikes,
    todayLikesCount,
    todayWishesCount,
    topLikes: likeList.slice(0, 3),
    totalUsers,
    todayNewUsers,
    todayLogsCount,
    todayActiveUsers: Object.keys(todayActiveUserSet).length,
    todayMsgs,
    directTodayCount: todayMsgs.filter(m => m.sourceType === '主動留言').length,
    pendingCount
  };
}

/**
 * 20:00 班（精簡）：3D 入口網站 ＋ LINE Bot 客服晚報
 */
function buildCoreDailyLineReport_(targetYmd) {
  const m = collectCoreDailyMetrics_(targetYmd);
  const medals = ['🥇', '🥈', '🥉'];
  const top3Text = m.topLikes.length > 0
    ? m.topLikes.map((x, i) => `${medals[i]}${x.name}(${x.count})`).join(' ')
    : '尚無';
  const aiCount = m.todayMsgs.length - m.directTodayCount;
  const msgLines = m.todayMsgs.length > 0
    ? m.todayMsgs.slice(-3).reverse().map((x, i) =>
        `  ${i + 1}.${x.sourceType === '主動留言' ? '🔴' : '🟡'}${x.userName}：${truncateText_(x.message, 24)}`
      ).join('\n')
    : '  （今日無待轉達留言）';

  return (
    `📊【20:00 主站與客服日報｜${m.todaySlash}】\n\n` +
    `🌐 3D 入口網站\n` +
    `• 開啟 ${m.webOpens} 次｜LINE登入 ${m.liffUniqueCount} 人｜❤️+${m.todayLikesCount}(累${m.totalLikes})｜許願 ${m.todayWishesCount}\n` +
    `• TOP3：${top3Text}\n\n` +
    `🤖 LINE Bot 客服\n` +
    `• 好友 ${m.totalUsers} 人(+${m.todayNewUsers})｜互動 ${m.todayLogsCount} 次(${m.todayActiveUsers}人)\n` +
    `• 今日留言 ${m.todayMsgs.length} 則(🔴${m.directTodayCount} 🟡${aiCount})｜待寄 ${m.pendingCount}\n` +
    `${msgLines}\n\n` +
    `💡 21:00 將推播作品數據日報，或輸入「作品日報」立即查看`
  );
}

/**
 * 21:00 班（精簡）：聖誕刮刮樂 ＋ 默契遊戲 ＋ 物理動畫網站晚報
 */
function buildWorksDailyLineReport_(targetYmd, syncScratchStats) {
  const todayStr = targetYmd || Utilities.formatDate(new Date(), "Asia/Taipei", "yyyy-MM-dd");
  const todaySlash = todayStr.replace(/-/g, '/');
  const ss = getAppSpreadsheet();

  const scratch = fetchScratchCardStats_(Boolean(syncScratchStats));
  let scratchLine = '• 暫無法讀取統計 API';
  if (scratch) {
    const t = scratch.today || {};
    const a = scratch.totalAllTime || {};
    scratchLine =
      `• 今日：${t.totalCreated || 0} 張(${t.uniqueCreators || 0}人)｜刮開 ${t.scratchedCount || 0} 張(${t.scratchRate || '0.0%'})\n` +
      `• 累計：${a.totalCreated || 0} 張(${a.uniqueCreators || 0}人｜總刮開率 ${a.scratchRate || '0.0%'})`;
  }

  const couple = readAppDailyStats_(ss, 'couple_game', todayStr);
  const coupleTop = couple.topItems.length > 0
    ? couple.topItems.map(x => `${x.name}×${x.count}`).join('、')
    : '尚無建房紀錄';

  const physics = readAppDailyStats_(ss, 'physics_portal', todayStr);
  const physicsTop = physics.topItems.length > 0
    ? physics.topItems.map((x, i) => `${i + 1}.${x.name}(${x.count})`).join(' ')
    : '尚無點閱紀錄';

  return (
    `🎮【21:00 作品與物理網日報｜${todaySlash}】\n\n` +
    `🎄 聖誕照片刮刮樂\n${scratchLine}\n\n` +
    `💘 雙人默契大考驗\n` +
    `• 今日：開啟 ${couple.todayVisits} 次｜開房 ${couple.todayActions} 場（累 ${couple.totalVisits} 次/${couple.totalActions} 場）\n` +
    `• 熱門模式：${coupleTop}\n\n` +
    `⚛️ 物理動畫教學網 (yihua-physics)\n` +
    `• 今日：開啟 ${physics.todayVisits} 次｜教材點閱 ${physics.todayActions} 次（累 ${physics.totalVisits} 次）\n` +
    `• 今日熱門：${physicsTop}`
  );
}

/**
 * 手動指令「日報」：一頁精簡全覽版（5 大系統各 1~2 行）
 */
function buildDailyLineSummaryReport_(targetYmd, syncScratchStats) {
  const m = collectCoreDailyMetrics_(targetYmd);
  const ss = getAppSpreadsheet();
  const scratch = fetchScratchCardStats_(Boolean(syncScratchStats));
  const couple = readAppDailyStats_(ss, 'couple_game', m.todayStr);
  const physics = readAppDailyStats_(ss, 'physics_portal', m.todayStr);

  const stT = (scratch && scratch.today) || {};
  const stA = (scratch && scratch.totalAllTime) || {};
  const top1Like = m.topLikes[0] ? `${m.topLikes[0].name}(${m.topLikes[0].count}❤️)` : '無';
  const top1Phys = physics.topItems[0] ? `${physics.topItems[0].name}(${physics.topItems[0].count})` : '無';

  return (
    `📊【今日全站精簡總覽｜${m.todaySlash}】\n\n` +
    `🌐 3D入口網：開 ${m.webOpens}｜LIFF ${m.liffUniqueCount}人｜❤️+${m.todayLikesCount}(冠:${top1Like})\n` +
    `🤖 LINE Bot：友 ${m.totalUsers}(+${m.todayNewUsers})｜互動 ${m.todayLogsCount}｜留言 ${m.todayMsgs.length}(待${m.pendingCount})\n` +
    `🎄 刮刮樂：今 ${stT.totalCreated || 0}張(${stT.scratchRate || '0%'})｜累 ${stA.totalCreated || 0}張\n` +
    `💘 默契遊戲：開 ${couple.todayVisits}｜建房 ${couple.todayActions}場（累${couple.totalActions}場）\n` +
    `⚛️ 物理動畫網：開 ${physics.todayVisits}｜點閱 ${physics.todayActions}（熱:${top1Phys}）\n\n` +
    `💡 輸入「客服日報」或「作品日報」可看分類明細`
  );
}

/**
 * 統一管理員 Email 報告寄送函式（全面取代 LINE pushMessage，零推播額度消耗）
 */
function sendAdminReportEmail_(subject, bodyText) {
  if (!ADMIN_EMAIL) {
    Logger.log('⚠️ 未設定 ADMIN_EMAIL，略過寄送管理員 Email：' + subject);
    return false;
  }
  try {
    MailApp.sendEmail({
      to: ADMIN_EMAIL,
      subject: String(subject || '【華爸的數位工具】系統報告'),
      body: String(bodyText || '')
    });
    return true;
  } catch (e) {
    Logger.log('sendAdminReportEmail_ 失敗: ' + e.message);
    return false;
  }
}

/**
 * 將今日全站總覽、客服明細、作品明細與本月成效整合為「單封 Email」寄送給管理員（零 LINE 推播消耗）
 */
function sendDailyAdminEmailReport_(options) {
  const opts = options || {};
  if (!ADMIN_EMAIL) return '⚠️ 尚未設定 ADMIN_EMAIL！';
  const todayStr = Utilities.formatDate(new Date(), "Asia/Taipei", "yyyy-MM-dd");
  const props = PropertiesService.getScriptProperties();
  if (!opts.force && props.getProperty('LAST_ADMIN_DAILY_EMAIL_DATE') === todayStr) {
    return `今日 (${todayStr}) 整合營運日報 Email 已寄出過。`;
  }

  const summaryBlock = buildDailyLineSummaryReport_();
  const coreBlock = buildCoreDailyLineReport_(todayStr);
  const worksBlock = buildWorksDailyLineReport_(todayStr, true);
  const monthlyBlock = getBotMonthlyMetricsReport_();

  const divider = '\n\n' + '========================================\n\n';
  const fullBody = [
    summaryBlock,
    coreBlock,
    worksBlock,
    monthlyBlock,
    `📋 Google 試算表後台：https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/edit\n🏫 工具入口網：${PORTAL_WEB_URL}`
  ].join(divider);

  const ok = sendAdminReportEmail_(`📊【華爸的數位工具】每日營運整合報告 (${todayStr})`, fullBody);
  if (ok) {
    props.setProperty('LAST_ADMIN_DAILY_EMAIL_DATE', todayStr);
    Logger.log(`✅ 已寄出單封每日營運整合報告 Email 至 ${ADMIN_EMAIL} (${todayStr})`);
    return `✅ 已將今日整合營運報告以單封 Email 寄送至 ${ADMIN_EMAIL}（零 LINE 推播額度消耗）！`;
  }
  return '❌ 寄送每日營運整合報告 Email 失敗，請檢查執行日誌。';
}

function maybeSendDailyLineReportOnceToday_() {
  try {
    const res = sendDailyAdminEmailReport_({ force: false });
    return res.indexOf('✅') === 0;
  } catch (e) {
    Logger.log("maybeSendDailyLineReportOnceToday_ 失敗: " + e.message);
    return false;
  }
}

/**
 * 保留舊觸發函式名稱相容（若仍有舊 21:00 排程觸發，會自動去重並改走單封 Email，不再消耗 LINE 推播）
 */
function sendWorksDailyLineReport() {
  return sendDailyAdminEmailReport_({ force: false });
}

function sendDailyLineSummaryReport() {
  return sendDailyAdminEmailReport_({ force: true });
}

function logFeedback(userId, userName, currentSystem, feedbackText) {
  try {
    const ss = getAppSpreadsheet();
    let sheet = ss.getSheetByName('Feedback');
    if (!sheet) {
      sheet = ss.insertSheet('Feedback');
      sheet.appendRow(['時間', 'User ID', '發問同事', '對應系統', '回饋與建議內容']);
    }
    const timestamp = Utilities.formatDate(new Date(), "GMT+8", "yyyy/MM/dd HH:mm:ss");
    sheet.appendRow([timestamp, userId, userName, currentSystem || '未指定', feedbackText]);
  } catch (e) {}
}

function addCalendarEvent(title, startTimeStr, endTimeStr, description) {
  try {
    const cal = CalendarApp.getDefaultCalendar();
    const start = parseFlexibleDate(startTimeStr);
    if (!start) return `❌ 無法辨識時間格式「${startTimeStr}」`;

    const end = endTimeStr ? parseFlexibleDate(endTimeStr) : new Date(start.getTime() + 60 * 60 * 1000);
    const event = cal.createEvent(title, start, end, { description: description });
    return `✅ 已為您在 Google 日曆建立行程！\n📅 標題：${event.getTitle()}\n⏰ 時間：${Utilities.formatDate(start, "GMT+8", "yyyy/MM/dd HH:mm")}`;
  } catch (e) {
    return `❌ 日曆建立失敗：${e.message}`;
  }
}

function parseFlexibleDate(timeStr) {
  if (!timeStr) return null;
  const now = new Date();
  const currentYear = now.getFullYear();
  let str = timeStr.trim().replace(/-/g, '/');

  let match = str.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})\s+(\d{1,2})[:：]?(\d{2})$/);
  if (match) {
    return new Date(parseInt(match[1]), parseInt(match[2]) - 1, parseInt(match[3]), parseInt(match[4]), parseInt(match[5]));
  }

  match = str.match(/^(\d{1,2})\/(\d{1,2})\s+(\d{1,2})[:：]?(\d{2})$/);
  if (match) {
    let d = new Date(currentYear, parseInt(match[1]) - 1, parseInt(match[2]), parseInt(match[3]), parseInt(match[4]));
    if (d < now) d.setFullYear(currentYear + 1);
    return d;
  }
  return null;
}

function addQAItem(system, category, content) {
  try {
    const ss = getAppSpreadsheet();
    let sheet = ss.getSheetByName('QA');
    if (!sheet) {
      sheet = ss.insertSheet('QA');
      sheet.appendRow(['系統名稱', '功能分類', '內容說明', '圖片或GIF網址']);
    }
    sheet.appendRow([system, category, content, '']);
    return `✅ 成功新增問答！\n【${system} - ${category}】\n說明：${content}`;
  } catch (e) {
    return `❌ 新增問答失敗：${e.message}`;
  }
}

/**
 * 冪等寫入/更新「校園AI快速表單系統 (GAS Quick Form)」之 4 筆完整客服 QA 並刷新快取
 */
function syncQuickFormQA_() {
  const sysName = '校園AI快速表單系統';
  const rowsToUpsert = [
    [
      sysName,
      '功能說明',
      '【校園AI快速表單系統（GAS Quick Form）】核心功能：\n' +
      '1. 🤖 內建 AI 表單指揮官（側邊欄）：免懂複雜語法！只要貼上學校活動公告或用口語聊天（如「問葷素、便當 100/110 元、低收半價並算總計」），AI 自動診斷進度、設計 8 種題型與計費公式，並提供「安全預覽確認卡」，按下確認套用才寫入試算表。\n' +
      '2. 學號驗證與防重複報名：學生輸入學號自動帶出班級、座號與姓名；截止前可再次登入檢視並覆蓋修改，即時試算總金額與折扣。\n' +
      '3. 自動分班、導師動態同步與收據列印：一鍵建立全校班級分頁與 SUM 合計、匯出各班試算表寄信通知導師（後續異動自動動態同步免重寄連結），並支援上傳電子單位印章批次列印收據／PDF。',
      ''
    ],
    [
      sysName,
      '操作注意事項',
      '【操作注意事項】\n' +
      '1. 原始名單欄位要求：A 欄必須為班級、B 欄起為基本資料，且「C 欄必須為學號」（供學生驗證身分與寫回比對）；導師名單固定為 A 欄班級、B 欄導師、C 欄 Email。\n' +
      '2. Web App 部署權限：首次上線請點「擴充功能 → Apps Script → 部署 → 新增部署（網頁應用程式）」，執行身分選「我」、誰可以存取選「所有人」。日後換辦新活動或改題目，不用重新部署即可沿用原網址！\n' +
      '3. AI 助理金鑰與安全：公開模板完全不含個人 API Key，開箱即可透過公用中繼站免費試用；也可在側邊欄右上角「⚙️ API」填入自己的免費 Gemini API Key（存於個人 UserProperties，分享試算表給同事也不外洩）。\n\n' +
      '若操作仍有疑問，可點選下方「留言給管理員」聯繫華爸。',
      ''
    ],
    [
      sysName,
      '常見排雷FAQ',
      '【常見排雷 FAQ】\n' +
      'Q1：換辦新活動或修改題目後，需要重新部署 Web App 嗎？\n' +
      'A1：不需要！只要程式本身沒改動，用選單清空舊報名紀錄、改好題目與開放時間後，原本發給學生的網址可直接沿用。\n\n' +
      'Q2：學生填錯資料想修改怎麼辦？\n' +
      'A2：在截止時間前，學生再次打開同一報名網址並輸入原學號，系統會自動帶回上次填寫內容，修改送出即覆蓋原紀錄並自動同步更新導師試算表。\n\n' +
      'Q3：為什麼學生打不開報名網頁，或 AI 助理出現額度錯誤？\n' +
      'A3：打不開網頁請確認部署設定「誰可以存取」為「所有人」；AI 若遇公用額度滿載，請點側邊欄右上角「⚙️ API」改填免費申請的個人 Google AI Studio API Key（推薦模型 gemini-4-hydrogen 或 gemini-3.5-flash-lite）。',
      ''
    ],
    [
      sysName,
      '設定與試用入口',
      '本機器人僅提供功能介紹、操作注意事項與管理員聯繫服務。\n\n' +
      '若要一鍵複製試算表模板、體驗 AI 建表助理或查看完整教學，請使用 LINE 開啟「華爸的數位工具」網頁入口：\n' +
      `${PORTAL_LIFF_URL}\n\n` +
      '（直連網址）\n' +
      '一鍵建立試算表副本：https://docs.google.com/spreadsheets/d/1vlzrULmbT8QX8wLcdEp2D6s8C3zoTdTqT4jir5-LVAo/copy\n' +
      'GitHub 專案與說明：https://github.com/huahua718-creator/GAS_Quick_Form',
      ''
    ]
  ];

  const ss = getAppSpreadsheet();
  let sheet = ss.getSheetByName('QA');
  if (!sheet) {
    sheet = ss.insertSheet('QA');
    sheet.appendRow(['系統名稱', '功能分類', '內容說明', '圖片或GIF網址']);
  }

  const data = sheet.getDataRange().getValues();
  let updated = 0;
  let inserted = 0;

  rowsToUpsert.forEach(item => {
    let foundRow = -1;
    for (let i = 1; i < data.length; i++) {
      if (String(data[i][0] || '').trim() === item[0] && String(data[i][1] || '').trim() === item[1]) {
        foundRow = i + 1;
        break;
      }
    }
    if (foundRow !== -1) {
      sheet.getRange(foundRow, 1, 1, 4).setValues([item]);
      updated++;
    } else {
      sheet.appendRow(item);
      inserted++;
    }
  });

  SpreadsheetApp.flush();
  clearQACache();
  return {
    status: 'ok',
    system: sysName,
    inserted: inserted,
    updated: updated,
    systems: getDynamicSystems()
  };
}

/**
 * 冪等寫入/更新「MakerFlow 自評互評」之 4 筆完整客服 QA 並刷新快取
 */
function syncMakerFlowQA_() {
  const sysName = 'MakerFlow 自評互評';
  const rowsToUpsert = [
    [
      sysName,
      '功能說明',
      '【MakerFlow 自評互評與分組評分系統】核心功能：\n' +
      '1. 期初分組精靈：支援貼上 Excel 名單或由成績系統 TeacherHub 帶入 ?scoreApi= 一鍵匯入班級名冊、拖曳換組、產生 4 碼小組密碼與 A4 登入小卡。\n' +
      '2. 教室大屏加分板與 QR 掃碼互評：即時跳分音效紙花與一鍵 Undo；創客市集一鍵列印全班 A4 四格立牌，手機掃碼選取名單自動鎖定自評／互評並採 Upsert 防灌票，弱網自動暫存草稿。\n' +
      '3. 組內貢獻係數與成績統合：組內分工互評自動換算建議貢獻係數（0.60–1.20）防搭便車，支援教師規準評分、三方疊圖雷達圖、A4 學習歷程列印，以及單欄整合總分／分項多欄一鍵寫回 Google 試算表成績系統。',
      ''
    ],
    [
      sysName,
      '操作注意事項',
      '【操作注意事項】\n' +
      '1. BYOK 隱私資料模式：本工具僅提供前端介面，所有班級名單與評分資料皆回存教師個人的 Google 試算表與成績系統，不集中保存學生資料。\n' +
      '2. 公開 Demo 說明：首次體驗可開啟「本機 Demo 模擬模式」，內建資料一律為「範例姓名，非真實學生」。\n' +
      '3. 成績系統串接：從成績系統 TeacherHub 點擊「MakerFlow 自評互評」開啟會自動帶入 ?scoreApi= 網址，期末寫回時輸入教師 PIN 碼即可同步（亦可匯出 UTF-8 BOM CSV）。\n\n' +
      '若操作仍有疑問，可點選下方「留言給管理員」聯繫華爸。',
      ''
    ],
    [
      sysName,
      '常見排雷FAQ',
      '【常見排雷 FAQ】\n' +
      'Q1：同組學生掃描自己攤位 QR Code 會不會誤記為外組互評？\n' +
      'A1：不會！選擇座號姓名後後端會自動查表強制鎖定評分類型（同組為 SELF、外組為 PEER），並以 UnitID + TeamID + ReviewerKey + Type 採 Upsert 覆蓋更新，避免重複灌票。\n\n' +
      'Q2：創客市集現場 Wi-Fi 不穩，評分打到一半斷線怎麼辦？\n' +
      'A2：手機掃碼表單會即時將草稿暫存於 localStorage，重整或重連後不需重打，背景寫入也支援指數退避重試。\n\n' +
      'Q3：期末分數會超過 100 分嗎？\n' +
      'A3：系統支援相對最高分制、目標滿分門檻制與基準分加減制，所有換算後成績皆嚴格限制在 0–100 分區間。',
      ''
    ],
    [
      sysName,
      '設定與試用入口',
      '本機器人定位為回訪與更新通知通道；完整操作手冊與自架 GAS 後端說明請參考 GitHub README。\n\n' +
      '線上工具入口（BYOK 免安裝）：https://makerflow.huabamagic.com\n' +
      '全部工具總入口：https://huabamagic.com\n' +
      'GitHub 專案與說明：https://github.com/huahua718-creator/MakerFlow',
      ''
    ]
  ];

  const ss = getAppSpreadsheet();
  let sheet = ss.getSheetByName('QA');
  if (!sheet) {
    sheet = ss.insertSheet('QA');
    sheet.appendRow(['系統名稱', '功能分類', '內容說明', '圖片或GIF網址']);
  }

  const data = sheet.getDataRange().getValues();
  let updated = 0;
  let inserted = 0;

  rowsToUpsert.forEach(item => {
    let foundRow = -1;
    for (let i = 1; i < data.length; i++) {
      if (String(data[i][0] || '').trim() === item[0] && String(data[i][1] || '').trim() === item[1]) {
        foundRow = i + 1;
        break;
      }
    }
    if (foundRow !== -1) {
      sheet.getRange(foundRow, 1, 1, 4).setValues([item]);
      updated++;
    } else {
      sheet.appendRow(item);
      inserted++;
    }
  });

  SpreadsheetApp.flush();
  clearQACache();
  return {
    status: 'ok',
    system: sysName,
    inserted: inserted,
    updated: updated,
    systems: getDynamicSystems()
  };
}

// ============================================================
// 📑 跨試算表一鍵整合與初始化工具 (Unify Two Spreadsheets)
// ============================================================

/**
 * 將試算表升級整合為「六合一全能總表」
 * 包含：Projects, SystemState, QA, Users, Logs, Feedback
 */
function unifyMasterSpreadsheet() {
  const ss = getAppSpreadsheet();
  const createdSheets = [];

  // 1. Projects 分頁 (DevPromote-Bot 專案資產庫)
  if (!ss.getSheetByName('Projects')) {
    const pSheet = ss.insertSheet('Projects');
    pSheet.appendRow(['id', 'name', 'target_audience', 'pain_point', 'time_saved', 'demo_url', 'github_url', 'status', 'last_posted']);
    pSheet.appendRow([
      'scoring-system',
      '智慧學校成績管理與跨班分析系統',
      '國高中導師、科任教師、教務行政人員',
      '手寫成績單登打耗費大量時間、跨班分析與母群五標常模計算繁瑣、家長查詢缺乏安全分流',
      'Gemini 視覺 AI 辨識手寫照片省下 80% 登打時間，自動產出五標常模、四色預警與家長獨立查詢端',
      'https://github.com/huahua718-creator/Scoring-system',
      'https://github.com/huahua718-creator/Scoring-system',
      'ACTIVE',
      ''
    ]);
    pSheet.setFrozenRows(1);
    createdSheets.push('Projects');
  }

  // 2. SystemState 分頁 (DevPromote-Bot Telegram 審核暫存)
  if (!ss.getSheetByName('SystemState')) {
    const sSheet = ss.insertSheet('SystemState');
    sSheet.appendRow(['current_project_id', 'current_draft_text', 'telegram_message_id']);
    sSheet.setFrozenRows(1);
    createdSheets.push('SystemState');
  }

  // 3. QA 分頁 (LineBot 智慧客服知識庫)
  if (!ss.getSheetByName('QA')) {
    const qSheet = ss.insertSheet('QA');
    qSheet.appendRow(['系統名稱', '功能分類', '內容說明', '圖片或GIF網址']);
    qSheet.setFrozenRows(1);
    createdSheets.push('QA');
  }

  // 4. Users 分頁
  if (!ss.getSheetByName('Users')) {
    const uSheet = ss.insertSheet('Users');
    uSheet.appendRow(['User ID', '顯示名稱', '角色/職稱', '最後互動時間']);
    uSheet.setFrozenRows(1);
    createdSheets.push('Users');
  }

  // 5. Logs 分頁
  if (!ss.getSheetByName('Logs')) {
    const lSheet = ss.insertSheet('Logs');
    lSheet.appendRow(['時間', '使用者名稱', 'User ID', '查詢系統', '對話/問題內容']);
    lSheet.setFrozenRows(1);
    createdSheets.push('Logs');
  }

  // 6. Feedback 分頁
  if (!ss.getSheetByName('Feedback')) {
    const fSheet = ss.insertSheet('Feedback');
    fSheet.appendRow(['時間', 'User ID', '發問同事', '對應系統', '回饋與建議內容']);
    fSheet.setFrozenRows(1);
    createdSheets.push('Feedback');
  }

  // 7. Wishes 分頁 (3D 像素校園許願池留言簿，v3.5 含頭像與 LINE 完工通知 User ID)
  if (!ss.getSheetByName('Wishes')) {
    const wSheet = ss.insertSheet('Wishes');
    wSheet.appendRow(['timestamp', 'nickname', 'category', 'content', 'avatarUrl', 'lineUserId', 'status']);
    wSheet.setFrozenRows(1);
    createdSheets.push('Wishes');
  } else {
    migrateWishesSheetSchema_(ss.getSheetByName('Wishes'));
  }

  // 8. Likes 分頁 (3D 像素校園專案實用推推統計)
  if (!ss.getSheetByName('Likes')) {
    const kSheet = ss.insertSheet('Likes');
    kSheet.appendRow(['projectId', 'count', 'updatedAt']);
    kSheet.setFrozenRows(1);
    createdSheets.push('Likes');
  }

  // 9. UserLikes 分頁 (v3.5 LIFF 用戶跨裝置防重複按讚)
  if (!ss.getSheetByName('UserLikes')) {
    const ulSheet = ss.insertSheet('UserLikes');
    ulSheet.appendRow(['userId', 'projectId', 'timestamp']);
    ulSheet.setFrozenRows(1);
    createdSheets.push('UserLikes');
  }

  // 10. Visitors 分頁 (v3.5 線上同逛校園即時訪客)
  if (!ss.getSheetByName('Visitors')) {
    const vSheet = ss.insertSheet('Visitors');
    vSheet.appendRow(['userId', 'displayName', 'avatarUrl', 'lastActive']);
    vSheet.setFrozenRows(1);
    createdSheets.push('Visitors');
  }

  // 11. AdminQueue 分頁 (每日 08:00 / 20:00 管理員彙整通知佇列)
  if (!ss.getSheetByName(ADMIN_QUEUE_SHEET_NAME)) {
    getOrCreateAdminQueueSheet_(ss);
    createdSheets.push(ADMIN_QUEUE_SHEET_NAME);
  }

  // 12. PortalDaily 分頁 (入口網站每日網頁開啟與 LIFF 登入統計)
  if (!ss.getSheetByName(PORTAL_DAILY_SHEET_NAME)) {
    getOrCreatePortalDailySheet_(ss);
    createdSheets.push(PORTAL_DAILY_SHEET_NAME);
  }

  Logger.log(`✅ 試算表整合完成！新增分頁: ${createdSheets.join(', ') || '所有分頁已就緒'}`);
  return `✅ 試算表整合完成！共檢查 12 個核心分頁。新增：${createdSheets.join(', ') || '無（已齊全）'}`;
}

// ============================================================
// 🌐 3D 像素校園 v3.5 許願池、按讚、UserLikes 與線上訪客雲端同步模組
// ============================================================

function migrateWishesSheetSchema_(sheet) {
  if (!sheet || sheet.getLastRow() < 1) return;
  const header = sheet.getRange(1, 1, 1, Math.max(5, sheet.getLastColumn())).getValues()[0];
  if (String(header[4] || '').trim() === 'status') {
    const lastRow = sheet.getLastRow();
    const values = sheet.getRange(1, 1, lastRow, 5).getValues();
    const migrated = [['timestamp', 'nickname', 'category', 'content', 'avatarUrl', 'lineUserId', 'status']];
    for (let i = 1; i < values.length; i++) {
      migrated.push([
        values[i][0],
        values[i][1],
        values[i][2],
        values[i][3],
        '',
        '',
        values[i][4] || 'open'
      ]);
    }
    sheet.getRange(1, 1, migrated.length, 7).setValues(migrated);
  }
}

function getOrCreateWishesSheet_(ss) {
  let sheet = ss.getSheetByName('Wishes');
  if (!sheet) {
    sheet = ss.insertSheet('Wishes');
    sheet.appendRow(['timestamp', 'nickname', 'category', 'content', 'avatarUrl', 'lineUserId', 'status']);
    sheet.setFrozenRows(1);
  } else {
    migrateWishesSheetSchema_(sheet);
  }
  return sheet;
}

function getOrCreateLikesSheet_(ss) {
  let sheet = ss.getSheetByName('Likes');
  if (!sheet) {
    sheet = ss.insertSheet('Likes');
    sheet.appendRow(['projectId', 'count', 'updatedAt']);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function getOrCreateUserLikesSheet_(ss) {
  let sheet = ss.getSheetByName('UserLikes');
  if (!sheet) {
    sheet = ss.insertSheet('UserLikes');
    sheet.appendRow(['userId', 'projectId', 'timestamp']);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function getOrCreateVisitorsSheet_(ss) {
  let sheet = ss.getSheetByName('Visitors');
  if (!sheet) {
    sheet = ss.insertSheet('Visitors');
    sheet.appendRow(['userId', 'displayName', 'avatarUrl', 'lastActive', 'seenWelcome']);
    sheet.setFrozenRows(1);
  } else if (sheet.getLastColumn() < 5) {
    sheet.getRange(1, 5).setValue('seenWelcome');
  }
  return sheet;
}

function sanitizeHttpUrl_(rawUrl) {
  const s = String(rawUrl || '').trim();
  if (!s || s.length > 2048) return '';
  if (/[\u0000-\u001F\u007F"'<>]/.test(s)) return '';
  if (!/^https?:\/\//i.test(s)) return '';
  return s;
}

function getLineLoginChannelId_() {
  return String(SCRIPT_PROPS['LINE_LOGIN_CHANNEL_ID'] || String(LIFF_ID || '').split('-')[0] || '').trim();
}

function sha256Hex_(text) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(text || ''), Utilities.Charset.UTF_8);
  return bytes.map(b => ('0' + ((b + 256) % 256).toString(16)).slice(-2)).join('');
}

function hashVisitorPublicId_(rawId) {
  const clean = String(rawId || '').trim();
  if (!clean) return 'v_anon';
  let salt = SCRIPT_PROPS['VISITOR_HASH_SALT'] || '';
  if (!salt) {
    try {
      salt = Utilities.getUuid();
      PropertiesService.getScriptProperties().setProperty('VISITOR_HASH_SALT', salt);
      SCRIPT_PROPS['VISITOR_HASH_SALT'] = salt;
    } catch (e) {
      salt = 'hwaba_campus_salt';
    }
  }
  return 'v_' + sha256Hex_(salt + ':' + clean).slice(0, 12);
}

/**
 * 伺服器端驗證 LINE LIFF 憑證（idToken 優先，次選 accessToken），絕不採信前端自報 userId
 */
function verifyLineAuthToken_(idToken, accessToken) {
  const cleanIdToken = String(idToken || '').trim();
  const cleanAccessToken = String(accessToken || '').trim();
  if (!cleanIdToken && !cleanAccessToken) {
    return { provided: false, verified: false, userId: '', displayName: '', avatarUrl: '' };
  }

  const channelId = getLineLoginChannelId_();
  if (!channelId) {
    return { provided: true, verified: false, error: '伺服器未設定 LINE_LOGIN_CHANNEL_ID' };
  }

  const cache = CacheService.getScriptCache();
  const cacheKey = 'LINE_AUTH_' + sha256Hex_(cleanIdToken || cleanAccessToken).slice(0, 32);
  const cached = cache.get(cacheKey);
  if (cached) {
    try {
      const parsed = JSON.parse(cached);
      if (parsed && parsed.verified && parsed.userId) return parsed;
    } catch (e) {}
  }

  if (cleanIdToken) {
    try {
      const res = UrlFetchApp.fetch('https://api.line.me/oauth2/v2.1/verify', {
        method: 'post',
        payload: { id_token: cleanIdToken, client_id: channelId },
        muteHttpExceptions: true
      });
      if (res.getResponseCode() === 200) {
        const body = JSON.parse(res.getContentText() || '{}');
        if (body && body.sub && String(body.aud || '') === channelId) {
          const verified = {
            provided: true,
            verified: true,
            userId: String(body.sub).trim(),
            displayName: String(body.name || '校園夥伴').trim().slice(0, 30),
            avatarUrl: sanitizeHttpUrl_(body.picture || '')
          };
          cache.put(cacheKey, JSON.stringify(verified), 300);
          return verified;
        }
      }
    } catch (e) {
      Logger.log('LINE idToken 驗證異常: ' + e.message);
    }
  }

  if (cleanAccessToken) {
    try {
      const vRes = UrlFetchApp.fetch(
        'https://api.line.me/oauth2/v2.1/verify?access_token=' + encodeURIComponent(cleanAccessToken),
        { method: 'get', muteHttpExceptions: true }
      );
      if (vRes.getResponseCode() === 200) {
        const vBody = JSON.parse(vRes.getContentText() || '{}');
        if (vBody && String(vBody.client_id || '') === channelId && Number(vBody.expires_in || 0) > 0) {
          const pRes = UrlFetchApp.fetch('https://api.line.me/v2/profile', {
            method: 'get',
            headers: { Authorization: 'Bearer ' + cleanAccessToken },
            muteHttpExceptions: true
          });
          if (pRes.getResponseCode() === 200) {
            const pBody = JSON.parse(pRes.getContentText() || '{}');
            if (pBody && pBody.userId) {
              const verified = {
                provided: true,
                verified: true,
                userId: String(pBody.userId).trim(),
                displayName: String(pBody.displayName || '校園夥伴').trim().slice(0, 30),
                avatarUrl: sanitizeHttpUrl_(pBody.pictureUrl || '')
              };
              cache.put(cacheKey, JSON.stringify(verified), 300);
              return verified;
            }
          }
        }
      }
    } catch (e) {
      Logger.log('LINE accessToken 驗證異常: ' + e.message);
    }
  }

  return { provided: true, verified: false, error: 'LINE 登入憑證無效或已過期' };
}

function checkCampusRateLimit_(bucketKey, maxCount, windowSec) {
  const cache = CacheService.getScriptCache();
  const key = 'RL_' + sha256Hex_(bucketKey).slice(0, 24);
  const current = parseInt(cache.get(key) || '0', 10) || 0;
  if (current >= maxCount) return false;
  cache.put(key, String(current + 1), windowSec);
  return true;
}

function handleCampusGetAll(authInput) {
  recordPortalDailyVisit_('web', '');
  const reqObj = authInput && typeof authInput === 'object' ? authInput : {};
  const auth = verifyLineAuthToken_(reqObj.idToken, reqObj.accessToken);
  if (auth.provided && !auth.verified) {
    return { status: 'error', code: 'INVALID_TOKEN', message: auth.error || 'LINE 登入憑證無效' };
  }

  const ss = getAppSpreadsheet();
  const wSheet = getOrCreateWishesSheet_(ss);
  const kSheet = getOrCreateLikesSheet_(ss);
  const ulSheet = getOrCreateUserLikesSheet_(ss);
  const vSheet = getOrCreateVisitorsSheet_(ss);

  // 1. 讀取許願便利貼（支援 7 欄新格式，並消毒 avatarUrl）
  const wishes = [];
  const wData = wSheet.getDataRange().getValues();
  for (let i = wData.length - 1; i >= 1; i--) {
    const row = wData[i];
    const has7Cols = wData[0].length >= 7 || String(wData[0][4] || '').trim() === 'avatarUrl';
    const status = String((has7Cols ? row[6] : row[4]) || 'open').trim().toLowerCase();
    if (status === 'hidden') continue;
    const rawDate = row[0];
    const dateStr = rawDate instanceof Date
      ? Utilities.formatDate(rawDate, 'Asia/Taipei', 'yyyy-MM-dd')
      : String(rawDate || '').slice(0, 10);
    const content = String(row[3] || '').trim();
    if (!content) continue;
    const avatarUrl = has7Cols ? sanitizeHttpUrl_(row[4] || '') : '';
    const lineUserId = has7Cols ? String(row[5] || '').trim() : '';
    wishes.push({
      nickname: String(row[1] || '熱血老師').trim(),
      category: String(row[2] || 'teacher').trim(),
      content: content,
      avatarUrl: avatarUrl,
      hasNotify: Boolean(lineUserId),
      status: status,
      date: dateStr
    });
    if (wishes.length >= 40) break;
  }

  // 2. 讀取各專案總按讚數
  const likes = {};
  const kData = kSheet.getDataRange().getValues();
  for (let i = 1; i < kData.length; i++) {
    const pid = String(kData[i][0] || '').trim();
    const cnt = parseInt(kData[i][1], 10) || 0;
    if (pid) likes[pid] = cnt;
  }

  // 3. 僅對已驗證 LINE 憑證的用戶回傳跨裝置已按讚清單與歡迎狀態
  const userLikedIds = [];
  let hasVisitedPortal = false;
  if (auth.verified && auth.userId) {
    const ulData = ulSheet.getDataRange().getValues();
    for (let i = 1; i < ulData.length; i++) {
      if (String(ulData[i][0] || '').trim() === auth.userId) {
        const pid = String(ulData[i][1] || '').trim();
        if (pid && !userLikedIds.includes(pid)) userLikedIds.push(pid);
      }
    }
    const vData = vSheet.getDataRange().getValues();
    for (let i = vData.length - 1; i >= 1; i--) {
      if (String(vData[i][0] || '').trim() === auth.userId && String(vData[i][4] || '').trim().toLowerCase() === 'yes') {
        hasVisitedPortal = true;
        break;
      }
    }
  }

  // 4. 僅從 10 分鐘短期快取讀取即時在線訪客（已雜湊化 visitorId，不外洩原始 LINE userId）
  const liveState = getLiveCampusState_();
  const activeVisitors = formatLiveVisitors_(liveState);

  return {
    status: 'ok',
    wishes: wishes,
    likes: likes,
    userLikedIds: userLikedIds,
    activeVisitors: activeVisitors,
    hasVisitedPortal: hasVisitedPortal,
    bellMode: liveState.bellMode || 'free',
    bellBy: liveState.bellBy || '',
    bellSeq: liveState.bellSeq || 0
  };
}

/**
 * 登記已驗證 LINE 用戶已看過歡迎簡介（資料最小化：不寫入名稱與頭像）
 */
function handleCampusMarkVisited(data) {
  const auth = verifyLineAuthToken_(data.idToken, data.accessToken);
  if (!auth.verified || !auth.userId) {
    return { status: 'error', code: 'AUTH_REQUIRED', message: auth.error || '需要有效的 LINE 登入憑證' };
  }
  const nowStr = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd HH:mm:ss');

  const ss = getAppSpreadsheet();
  const vSheet = getOrCreateVisitorsSheet_(ss);
  const vData = vSheet.getDataRange().getValues();
  for (let i = 1; i < vData.length; i++) {
    if (String(vData[i][0] || '').trim() === auth.userId) {
      vSheet.getRange(i + 1, 2, 1, 4).setValues([['', '', nowStr, 'yes']]);
      return { status: 'ok', hasVisitedPortal: true };
    }
  }
  vSheet.appendRow([auth.userId, '', '', nowStr, 'yes']);
  return { status: 'ok', hasVisitedPortal: true };
}

/**
 * 讓已驗證 LINE 用戶自助清除個人在線與歡迎紀錄
 */
function handleCampusDeleteMyVisitorData(data) {
  const auth = verifyLineAuthToken_(data.idToken, data.accessToken);
  if (!auth.verified || !auth.userId) {
    return { status: 'error', code: 'AUTH_REQUIRED', message: auth.error || '需要有效的 LINE 登入憑證' };
  }
  const lock = LockService.getScriptLock();
  try { lock.waitLock(3000); } catch (e) {}
  try {
    const state = getLiveCampusState_();
    delete state.visitors[auth.userId];
    saveLiveCampusState_(state);

    const ss = getAppSpreadsheet();
    const vSheet = getOrCreateVisitorsSheet_(ss);
    const vData = vSheet.getDataRange().getValues();
    for (let i = vData.length - 1; i >= 1; i--) {
      if (String(vData[i][0] || '').trim() === auth.userId) {
        vSheet.deleteRow(i + 1);
      }
    }
    return { status: 'ok', deleted: true };
  } finally {
    try { lock.releaseLock(); } catch (e) {}
  }
}

/**
 * 讓已驗證 LINE 用戶取消許願完工通知（清除 Wishes 分頁中對應之 lineUserId）
 */
function handleCampusCancelWishNotify(data) {
  const auth = verifyLineAuthToken_(data.idToken, data.accessToken);
  if (!auth.verified || !auth.userId) {
    return { status: 'error', code: 'AUTH_REQUIRED', message: auth.error || '需要有效的 LINE 登入憑證' };
  }
  const ss = getAppSpreadsheet();
  const wSheet = getOrCreateWishesSheet_(ss);
  const wData = wSheet.getDataRange().getValues();
  let cleared = 0;
  for (let i = 1; i < wData.length; i++) {
    if (String(wData[i][5] || '').trim() === auth.userId) {
      wSheet.getRange(i + 1, 6).setValue('');
      cleared++;
    }
  }
  return { status: 'ok', clearedCount: cleared };
}

/**
 * 排程清理函式：清除 Visitors 分頁中超過保留期限（預設 30 天）之過期紀錄與殘留名稱/頭像
 */
function cleanupExpiredVisitorRecords_(retentionDays) {
  const days = typeof retentionDays === 'number' && retentionDays > 0 ? retentionDays : 30;
  const cutoffMs = Date.now() - days * 24 * 60 * 60 * 1000;
  const ss = getAppSpreadsheet();
  const vSheet = getOrCreateVisitorsSheet_(ss);
  const vData = vSheet.getDataRange().getValues();
  let removed = 0;
  for (let i = vData.length - 1; i >= 1; i--) {
    const lastActiveRaw = vData[i][3];
    let activeMs = 0;
    if (lastActiveRaw instanceof Date) {
      activeMs = lastActiveRaw.getTime();
    } else if (lastActiveRaw) {
      const parsed = new Date(String(lastActiveRaw).replace(/-/g, '/'));
      if (!isNaN(parsed.getTime())) activeMs = parsed.getTime();
    }
    if (!activeMs || activeMs < cutoffMs) {
      vSheet.deleteRow(i + 1);
      removed++;
    } else if (vData[i][1] || vData[i][2]) {
      // 資料最小化：清除歷史殘留名稱與頭像欄位
      vSheet.getRange(i + 1, 2, 1, 2).setValues([['', '']]);
    }
  }
  return { status: 'ok', removed: removed };
}

function handleCampusAddWish(data) {
  const auth = verifyLineAuthToken_(data.idToken, data.accessToken);
  if (auth.provided && !auth.verified) {
    return { status: 'error', code: 'INVALID_TOKEN', message: auth.error || 'LINE 登入憑證無效' };
  }

  const wantNotify = Boolean(data.wantNotify);
  if (wantNotify && !auth.verified) {
    return { status: 'error', code: 'AUTH_REQUIRED', message: '開啟完工通知需要有效的 LINE 登入憑證' };
  }

  const nickname = String(data.nickname || '熱血老師 / 訪客').trim().slice(0, 30);
  const category = ['animation', 'interactive', 'teacher', 'admin'].includes(String(data.category || '').trim())
    ? String(data.category).trim()
    : 'teacher';
  const content = String(data.content || '').trim().slice(0, 150);
  const avatarUrl = auth.verified ? sanitizeHttpUrl_(data.avatarUrl || '') : '';
  const lineUserId = wantNotify && auth.verified ? auth.userId : '';
  const clientRequestId = String(data.clientRequestId || '').trim().slice(0, 64);

  if (!content) {
    return { status: 'error', message: '許願內容不得為空' };
  }

  const lock = LockService.getScriptLock();
  try { lock.waitLock(3000); } catch (e) {}
  try {
    const cache = CacheService.getScriptCache();
    if (clientRequestId) {
      const dupKey = 'WISH_REQ_' + sha256Hex_(clientRequestId).slice(0, 24);
      const cachedWish = cache.get(dupKey);
      if (cachedWish) {
        try {
          return { status: 'ok', duplicate: true, wish: JSON.parse(cachedWish) };
        } catch (e) {
          return { status: 'ok', duplicate: true };
        }
      }
    }

    // 速率限制：避免匿名或異常重放洗版（10 分鐘內限流）
    const rlBucket = auth.verified ? ('wish_u_' + auth.userId) : 'wish_anon_global';
    const rlMax = auth.verified ? 10 : 20;
    if (!checkCampusRateLimit_(rlBucket, rlMax, 600)) {
      return { status: 'error', code: 'RATE_LIMITED', message: '送出過於頻繁，請稍候再試' };
    }

    const ss = getAppSpreadsheet();
    const wSheet = getOrCreateWishesSheet_(ss);
    const nowStr = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd HH:mm:ss');
    const dateOnly = nowStr.slice(0, 10);
    wSheet.appendRow([nowStr, nickname, category, content, avatarUrl, lineUserId, 'open']);
    const newRowIndex = wSheet.getLastRow();

    // 同步寫入 Feedback 分頁並透過 LINE 即時推播通知華爸
    try {
      let fSheet = ss.getSheetByName('Feedback');
      if (fSheet) {
        fSheet.appendRow([nowStr, lineUserId || 'PIXEL_CAMPUS', nickname, `3D校園許願池 (${category})`, content]);
      }
      if (ADMIN_EMAIL) {
        const notifyHint = lineUserId
          ? `\n🔔 此老師已開啟完工通知！完成後可在 LINE 回覆：\n許願完工:${newRowIndex}:已經幫您完成並上架囉！`
          : '';
        sendAdminReportEmail_(
          `📢【3D 像素校園 — 新許願便利貼 #${newRowIndex}】${nickname}`,
          `📢【3D 像素校園 — 新許願便利貼 #${newRowIndex}】\n👤 署名：${nickname}\n🏷️ 類別：${category}\n💬 許願內容：\n${content}${notifyHint}`
        );
      }
    } catch (notifyErr) {
      Logger.log('許願池通知略過: ' + notifyErr.message);
    }

    const wishPayload = {
      nickname: nickname,
      category: category,
      content: content,
      avatarUrl: avatarUrl,
      hasNotify: Boolean(lineUserId),
      status: 'open',
      date: dateOnly
    };
    if (clientRequestId) {
      const dupKey = 'WISH_REQ_' + sha256Hex_(clientRequestId).slice(0, 24);
      cache.put(dupKey, JSON.stringify(wishPayload), 21600);
    }

    return {
      status: 'ok',
      wish: wishPayload
    };
  } finally {
    try { lock.releaseLock(); } catch (e) {}
  }
}

function handleCampusAddLike(data) {
  const auth = verifyLineAuthToken_(data.idToken, data.accessToken);
  if (auth.provided && !auth.verified) {
    return { status: 'error', code: 'INVALID_TOKEN', message: auth.error || 'LINE 登入憑證無效' };
  }

  const projectId = String(data.projectId || '').trim().slice(0, 80);
  const clientRequestId = String(data.clientRequestId || '').trim().slice(0, 64);
  if (!projectId) {
    return { status: 'error', message: '缺少 projectId' };
  }

  const lock = LockService.getScriptLock();
  try { lock.waitLock(3000); } catch (e) {}
  try {
    const cache = CacheService.getScriptCache();
    if (clientRequestId) {
      const dupKey = 'LIKE_REQ_' + sha256Hex_(clientRequestId).slice(0, 24);
      const cachedResp = cache.get(dupKey);
      if (cachedResp) {
        try {
          return JSON.parse(cachedResp);
        } catch (e) {}
      }
    }

    const ss = getAppSpreadsheet();
    const kSheet = getOrCreateLikesSheet_(ss);
    const ulSheet = getOrCreateUserLikesSheet_(ss);
    const nowStr = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd HH:mm:ss');

    // 已驗證 LINE 用戶：強制每個專案限讚 1 次（依伺服器驗證後之 userId）
    if (auth.verified && auth.userId) {
      const ulData = ulSheet.getDataRange().getValues();
      for (let i = 1; i < ulData.length; i++) {
        if (String(ulData[i][0] || '').trim() === auth.userId && String(ulData[i][1] || '').trim() === projectId) {
          const kDataExisting = kSheet.getDataRange().getValues();
          let existingCount = 0;
          for (let j = 1; j < kDataExisting.length; j++) {
            if (String(kDataExisting[j][0] || '').trim() === projectId) {
              existingCount = parseInt(kDataExisting[j][1], 10) || 0;
              break;
            }
          }
          const alreadyRes = { status: 'ok', alreadyLiked: true, projectId: projectId, count: existingCount };
          if (clientRequestId) {
            cache.put('LIKE_REQ_' + sha256Hex_(clientRequestId).slice(0, 24), JSON.stringify(alreadyRes), 21600);
          }
          return alreadyRes;
        }
      }
      ulSheet.appendRow([auth.userId, projectId, nowStr]);
    } else {
      // 匿名按讚：套用速率限制防灌票
      if (!checkCampusRateLimit_('like_anon_' + projectId, 30, 600)) {
        return { status: 'error', code: 'RATE_LIMITED', message: '目前推推人數眾多，請稍後再試' };
      }
    }

    const kData = kSheet.getDataRange().getValues();
    let finalCount = 1;
    let found = false;
    for (let i = 1; i < kData.length; i++) {
      if (String(kData[i][0] || '').trim() === projectId) {
        finalCount = (parseInt(kData[i][1], 10) || 0) + 1;
        kSheet.getRange(i + 1, 2, 1, 2).setValues([[finalCount, nowStr]]);
        found = true;
        break;
      }
    }
    if (!found) {
      kSheet.appendRow([projectId, 1, nowStr]);
    }

    const okRes = { status: 'ok', projectId: projectId, count: finalCount };
    if (clientRequestId) {
      cache.put('LIKE_REQ_' + sha256Hex_(clientRequestId).slice(0, 24), JSON.stringify(okRes), 21600);
    }
    return okRes;
  } finally {
    try { lock.releaseLock(); } catch (e) {}
  }
}

function getLiveCampusState_() {
  const cache = CacheService.getScriptCache();
  const raw = cache.get('CAMPUS_LIVE_STATE_V1');
  let state = { bellMode: 'free', bellBy: '', bellSeq: 0, visitors: {} };
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        state = {
          bellMode: parsed.bellMode || 'free',
          bellBy: parsed.bellBy || '',
          bellSeq: parseInt(parsed.bellSeq, 10) || 0,
          visitors: parsed.visitors && typeof parsed.visitors === 'object' ? parsed.visitors : {}
        };
      }
    } catch (e) {}
  }
  const nowMs = Date.now();
  const tenMinMs = 10 * 60 * 1000;
  Object.keys(state.visitors).forEach(uid => {
    if (!state.visitors[uid] || (nowMs - (state.visitors[uid].lastSeen || 0)) > tenMinMs) {
      delete state.visitors[uid];
    }
  });
  return state;
}

function saveLiveCampusState_(state) {
  try {
    CacheService.getScriptCache().put('CAMPUS_LIVE_STATE_V1', JSON.stringify(state), 21600);
  } catch (e) {}
}

function formatLiveVisitors_(state) {
  const nowMs = Date.now();
  return Object.values(state.visitors || {})
    .sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0))
    .slice(0, 12)
    .map(lv => ({
      userId: hashVisitorPublicId_(lv.userId),
      displayName: lv.publicProfile ? (lv.displayName || '校園夥伴') : '校園夥伴',
      avatarUrl: lv.publicProfile ? sanitizeHttpUrl_(lv.avatarUrl || '') : '',
      x: lv.x,
      z: lv.z,
      spot: lv.spot || '',
      emote: (lv.emoteUntil && lv.emoteUntil > nowMs) ? lv.emote : '',
      emoteSeq: lv.emoteSeq || 0
    }));
}

function handleCampusLiveSync_() {
  const state = getLiveCampusState_();
  return {
    status: 'ok',
    bellMode: state.bellMode || 'free',
    bellBy: state.bellBy || '',
    bellSeq: state.bellSeq || 0,
    visitors: formatLiveVisitors_(state)
  };
}

function handleCampusSetBell(data) {
  const mode = ['free', 'class', 'recess'].includes(data.bellMode) ? data.bellMode : 'free';
  const byName = String(data.displayName || '線上老師').trim().slice(0, 30);
  const lock = LockService.getScriptLock();
  try { lock.waitLock(2000); } catch (e) {}
  try {
    const state = getLiveCampusState_();
    state.bellMode = mode;
    state.bellBy = byName;
    state.bellSeq = (state.bellSeq || 0) + 1;
    saveLiveCampusState_(state);
    return {
      status: 'ok',
      bellMode: state.bellMode,
      bellBy: state.bellBy,
      bellSeq: state.bellSeq
    };
  } finally {
    try { lock.releaseLock(); } catch (e) {}
  }
}

function handleCampusSendEmote(data) {
  const auth = verifyLineAuthToken_(data.idToken, data.accessToken);
  if (auth.provided && !auth.verified) {
    return { status: 'error', code: 'INVALID_TOKEN', message: auth.error || 'LINE 登入憑證無效' };
  }
  if (!auth.verified || !auth.userId) {
    return { status: 'error', code: 'AUTH_REQUIRED', message: '發送即時表情需要有效的 LINE 登入憑證' };
  }
  const publicProfile = Boolean(data.publicProfile);
  const displayName = publicProfile ? (auth.displayName || '校園夥伴') : '校園夥伴';
  const avatarUrl = publicProfile ? sanitizeHttpUrl_(auth.avatarUrl || '') : '';
  const emote = String(data.emote || '👋').trim().slice(0, 8);

  const lock = LockService.getScriptLock();
  try { lock.waitLock(2000); } catch (e) {}
  try {
    const nowMs = Date.now();
    const state = getLiveCampusState_();
    const prev = state.visitors[auth.userId] || {};
    state.visitors[auth.userId] = {
      userId: auth.userId,
      publicProfile: publicProfile,
      displayName: displayName,
      avatarUrl: avatarUrl,
      x: typeof data.x === 'number' ? data.x : prev.x,
      z: typeof data.z === 'number' ? data.z : prev.z,
      spot: data.spot !== undefined ? String(data.spot).slice(0, 32) : (prev.spot || ''),
      emote: emote,
      emoteSeq: (prev.emoteSeq || 0) + 1,
      emoteUntil: nowMs + 9000,
      lastSeen: nowMs
    };
    saveLiveCampusState_(state);
    return { status: 'ok', emote: emote, emoteSeq: state.visitors[auth.userId].emoteSeq };
  } finally {
    try { lock.releaseLock(); } catch (e) {}
  }
}

function handleCampusHeartbeat(data) {
  const auth = verifyLineAuthToken_(data.idToken, data.accessToken);
  if (auth.provided && !auth.verified) {
    return { status: 'error', code: 'INVALID_TOKEN', message: auth.error || 'LINE 登入憑證無效' };
  }
  if (!auth.verified || !auth.userId) {
    return { status: 'ok', anonymous: true };
  }

  // 隱私預設：除非用戶明確開啟 publicProfile，否則僅以「校園夥伴」顯示且不保存個資於試算表
  const publicProfile = Boolean(data.publicProfile);
  const displayName = publicProfile ? (auth.displayName || '校園夥伴') : '校園夥伴';
  const avatarUrl = publicProfile ? sanitizeHttpUrl_(auth.avatarUrl || '') : '';

  const nowMs = Date.now();
  const state = getLiveCampusState_();
  const prev = state.visitors[auth.userId] || {};

  state.visitors[auth.userId] = {
    userId: auth.userId,
    publicProfile: publicProfile,
    displayName: displayName,
    avatarUrl: avatarUrl,
    x: typeof data.x === 'number' ? data.x : prev.x,
    z: typeof data.z === 'number' ? data.z : prev.z,
    spot: data.spot !== undefined ? String(data.spot).slice(0, 32) : (prev.spot || ''),
    emote: (prev.emoteUntil && prev.emoteUntil > nowMs) ? prev.emote : '',
    emoteSeq: prev.emoteSeq || 0,
    emoteUntil: prev.emoteUntil || 0,
    lastSeen: nowMs
  };
  saveLiveCampusState_(state);

  if ((nowMs - (prev.dailyTrackedAt || 0)) > 60000) {
    state.visitors[auth.userId].dailyTrackedAt = nowMs;
    saveLiveCampusState_(state);
    recordPortalDailyVisit_('liff', hashVisitorPublicId_(auth.userId));
  }

  return { status: 'ok', bellSeq: state.bellSeq || 0, bellMode: state.bellMode || 'free' };
}

function notifyWishComplete_(targetKey, note) {
  const ss = getAppSpreadsheet();
  const wSheet = getOrCreateWishesSheet_(ss);
  const wData = wSheet.getDataRange().getValues();
  let matchRow = -1;

  const rowNum = parseInt(targetKey, 10);
  if (!isNaN(rowNum) && rowNum >= 2 && rowNum <= wData.length) {
    matchRow = rowNum;
  } else if (targetKey) {
    const keyLower = targetKey.toLowerCase();
    for (let i = wData.length - 1; i >= 1; i--) {
      const nick = String(wData[i][1] || '').toLowerCase();
      const content = String(wData[i][3] || '').toLowerCase();
      if (nick.includes(keyLower) || content.includes(keyLower)) {
        matchRow = i + 1;
        break;
      }
    }
  }

  if (matchRow === -1) {
    return `⚠️ 找不到符合「${targetKey}」的許願紀錄，請確認列號或關鍵字。`;
  }

  const row = wData[matchRow - 1];
  const nickname = String(row[1] || '老師');
  const wishContent = String(row[3] || '');
  const lineUserId = String(row[5] || '').trim();
  wSheet.getRange(matchRow, 7).setValue('done');

  if (!lineUserId) {
    return `✅ 已將第 ${matchRow} 列【${nickname}】的許願標記為 done（此筆未留 LINE User ID，未發送推播）。`;
  }

  const pushText =
    `🎉【許願工具完工通知】\n` +
    `${nickname} 您好！您在「華爸 3D 像素校園許願池」留下的願望已實現囉：\n\n` +
    `💬 原許願內容：「${wishContent}」\n` +
    (note ? `\n✨ 華爸回覆：\n${note}\n` : '') +
    `\n🏫 歡迎點擊前往 3D 像素校園體驗：\n${PORTAL_LIFF_URL}`;
  pushMessage(lineUserId, pushText);
  return `✅ 已通知【${nickname}】（第 ${matchRow} 列標記為 done）！`;
}

// 側邊欄工具相容介面
function onOpen() {
  try {
    SpreadsheetApp.getUi()
      .createMenu('🚀 LINE Bot 工具')
      .addItem('➕ 新增問答 / 應用程式', 'showQASidebar')
      .addItem('🧹 清除 QA 快取 (立即更新)', 'clearQACache')
      .addItem('📑 檢查/整合試算表分頁', 'unifyMasterSpreadsheet')
      .addSeparator()
      .addItem('⏰ 設定每日 08:00 / 20:00 彙整排程', 'runSetupAdminDigestTriggersFromMenu')
      .addItem('📬 立即寄送管理員彙整報告', 'runSendAdminDigestFromMenu')
      .addItem('📊 立即發送 LINE 每日營運日報', 'runSendDailyLineReportFromMenu')
      .addSeparator()
      .addItem('🌐 對齊 QA/Projects 新網址 (*.huabamagic.com)', 'runMigrateToolUrlsFromMenu')
      .addItem('🌟 執行本週許願池彙整 (Feedback)', 'runSendWeeklyFeedbackDigestFromMenu')
      .addItem('📈 查看本月成效與封鎖率月報', 'runShowMonthlyMetricsFromMenu')
      .addToUi();
  } catch (e) {}
}

function runMigrateToolUrlsFromMenu() {
  const res = migrateQASheetUrlsToHuabamagic_();
  clearQACache();
  try { SpreadsheetApp.getUi().alert(res.message); } catch (e) {}
}

function runSendWeeklyFeedbackDigestFromMenu() {
  const report = sendWeeklyFeedbackDigest_({ pushToAdmin: true });
  try { SpreadsheetApp.getUi().alert(report); } catch (e) {}
}

function runShowMonthlyMetricsFromMenu() {
  const report = getBotMonthlyMetricsReport_();
  try { SpreadsheetApp.getUi().alert(report); } catch (e) {}
}

/**
 * 批次將 Google 試算表 QA 與 Projects 分頁中的舊版臨時連結對齊為 *.huabamagic.com
 */
function migrateQASheetUrlsToHuabamagic_() {
  const ss = getAppSpreadsheet();
  const targetTabs = ['QA', 'Projects'];
  let replacedCells = 0;
  targetTabs.forEach(tabName => {
    const sheet = ss.getSheetByName(tabName);
    if (!sheet) return;
    const range = sheet.getDataRange();
    const values = range.getValues();
    let changed = false;
    for (let r = 1; r < values.length; r++) {
      for (let c = 0; c < values[r].length; c++) {
        const val = values[r][c];
        if (typeof val === 'string' && val.indexOf('http') !== -1) {
          const next = normalizeToolUrls_(val);
          if (next !== val) {
            values[r][c] = next;
            replacedCells++;
            changed = true;
          }
        }
      }
    }
    if (changed) range.setValues(values);
  });
  return {
    status: 'ok',
    replacedCells: replacedCells,
    message: `✅ 網址對齊完成！共更新 ${replacedCells} 個舊連結儲存格為 *.huabamagic.com。`
  };
}

/**
 * 共用 Flex Message 回覆函式（自動附上六格快捷列，方便一鍵切換其他卡片）
 */
function replyFlexMessage_(replyToken, flexMessage, introText) {
  const flexObj = Object.assign({}, flexMessage, {
    quickReply: {
      items: [
        { type: 'action', action: { type: 'message', label: '🧰 工具入口', text: '工具入口' } },
        { type: 'action', action: { type: 'message', label: '🆕 本週更新', text: '本週更新' } },
        { type: 'action', action: { type: 'message', label: '🌟 許願池', text: '許願池' } },
        { type: 'action', action: { type: 'message', label: '🎉 季節活動', text: '季節活動' } },
        { type: 'action', action: { type: 'message', label: '❓ 常見問題', text: '常見問題' } },
        { type: 'action', action: { type: 'message', label: '👨‍🏫 關於華爸', text: '關於華爸' } }
      ]
    }
  });
  const messages = introText ? [{ type: 'text', text: introText }, flexObj] : [flexObj];
  const res = UrlFetchApp.fetch('https://api.line.me/v2/bot/message/reply', {
    headers: {
      'Content-Type': 'application/json; charset=UTF-8',
      'Authorization': 'Bearer ' + LINE_ACCESS_TOKEN
    },
    method: 'post',
    payload: JSON.stringify({ replyToken: replyToken, messages: messages }),
    muteHttpExceptions: true
  });
  if (res.getResponseCode() !== 200) {
    Logger.log(`⚠️ replyFlexMessage_ 失敗 (${res.getResponseCode()}): ${res.getContentText()}`);
  }
}

function getWeeklyHighlightLines_() {
  const lines = [];
  try {
    const ss = getAppSpreadsheet();
    const wSheet = ss.getSheetByName('Wishes');
    if (wSheet) {
      const wData = wSheet.getDataRange().getValues();
      for (let i = wData.length - 1; i >= 1 && lines.length < 3; i--) {
        const status = String(wData[i][6] || '').trim().toLowerCase();
        const content = String(wData[i][3] || '').trim();
        if (status === 'done' && content) {
          lines.push(`✨ 已完工許願：${content.slice(0, 36)}`);
        }
      }
    }
  } catch (e) {}
  return lines;
}

/**
 * 本週更新摘要（讀取 Wishes 已完工項目＋近期更新，引導回訪 huabamagic.com）
 */
function buildWeeklyUpdatesReply_() {
  const lines = getWeeklyHighlightLines_();

  const highlightBlock = lines.length > 0
    ? lines.join('\n')
    : '• 🆕 新工具「MakerFlow 自評互評」上線：https://makerflow.huabamagic.com\n• 全系列工具全面啟用專屬網域 *.huabamagic.com\n• OMR 讀卡、大屏班務、物理模擬與探究實驗室持續優化中';

  return (
    `🆕【本週更新快報】\n\n` +
    `${highlightBlock}\n\n` +
    `🧰 立即開啟全部工具：${OFFICIAL_PORTAL_URL}\n` +
    `💡 有新功能想法？點下方「許願池」告訴華爸！`
  );
}

/**
 * 許願池每週彙整（Feedback ＋ Wishes 近 7 天整理，供採用公開回覆與追蹤新工具線索）
 */
function sendWeeklyFeedbackDigest_(options) {
  const opts = options || {};
  const ss = getAppSpreadsheet();
  const cutoffMs = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const leads = [];
  const feedbacks = [];

  const fSheet = ss.getSheetByName('Feedback');
  if (fSheet) {
    const fData = fSheet.getDataRange().getValues();
    for (let i = fData.length - 1; i >= 1; i--) {
      const ts = fData[i][0];
      const ms = ts instanceof Date ? ts.getTime() : new Date(String(ts || '').replace(/-/g, '/')).getTime();
      if (isNaN(ms) || ms < cutoffMs) continue;
      const nick = String(fData[i][2] || '老師').trim();
      const sys = String(fData[i][3] || '').trim();
      const msg = String(fData[i][4] || '').trim();
      if (!msg) continue;
      if (/想要|許願|希望|新增|開發|工具/.test(msg) || /許願/.test(sys)) {
        leads.push(`• [${nick}] ${msg.slice(0, 60)}`);
      } else {
        feedbacks.push(`• [${nick}/${sys}] ${msg.slice(0, 60)}`);
      }
    }
  }

  const report =
    `🌟【本週許願與回饋彙整（近 7 天）】\n` +
    `💡 新工具線索 (${leads.length} 則)：\n${leads.slice(0, 8).join('\n') || '（本週無新工具線索）'}\n\n` +
    `💬 一般回饋建議 (${feedbacks.length} 則)：\n${feedbacks.slice(0, 8).join('\n') || '（本週無一般回饋）'}\n\n` +
    `📢 提醒：採用後請於「許願完工:列號:說明」或下期月報公開回覆大家！`;

  if (opts.pushToAdmin !== false && ADMIN_EMAIL) {
    sendAdminReportEmail_('🌟【華爸的數位工具】本週許願與回饋彙整', report);
  }
  return report;
}

/**
 * 記錄 Bot 成效指標（Metrics 分頁：連結點擊、許願提交、許願回覆、推播、加入/封鎖）
 */
function recordBotMetric_(eventType, label, rawUserId) {
  try {
    const ss = getAppSpreadsheet();
    let mSheet = ss.getSheetByName('Metrics');
    if (!mSheet) {
      mSheet = ss.insertSheet('Metrics');
      mSheet.appendRow(['Timestamp', 'Month', 'EventType', 'Label', 'UserHash']);
      mSheet.setFrozenRows(1);
    }
    const now = new Date();
    const ts = Utilities.formatDate(now, 'Asia/Taipei', 'yyyy-MM-dd HH:mm:ss');
    const ym = Utilities.formatDate(now, 'Asia/Taipei', 'yyyy-MM');
    const uidHash = rawUserId ? hashVisitorPublicId_(rawUserId) : 'anon';
    mSheet.appendRow([ts, ym, String(eventType || ''), String(label || '').slice(0, 60), uidHash]);
  } catch (e) {}
}

/**
 * 產出本月成效量測報告（推播次數守門、連結點擊、許願回覆、封鎖率）
 */
function getBotMonthlyMetricsReport_() {
  const ym = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM');
  const props = PropertiesService.getScriptProperties();
  const broadcastCount = parseInt(props.getProperty('BROADCAST_COUNT_' + ym) || '0', 10) || 0;
  let clicks = 0, wishes = 0, wishReplies = 0, follows = 0, unfollows = 0;

  try {
    const ss = getAppSpreadsheet();
    const mSheet = ss.getSheetByName('Metrics');
    if (mSheet) {
      const data = mSheet.getDataRange().getValues();
      for (let i = 1; i < data.length; i++) {
        if (String(data[i][1] || '').trim() !== ym) continue;
        const type = String(data[i][2] || '').trim();
        if (type === 'keyword_click') clicks++;
        else if (type === 'wish_submit') wishes++;
        else if (type === 'wish_reply') wishReplies++;
        else if (type === 'follow') follows++;
        else if (type === 'unfollow') unfollows++;
      }
    }
  } catch (e) {}

  const denom = Math.max(1, follows + unfollows);
  const blockRate = ((unfollows / denom) * 100).toFixed(1);
  return (
    `📈【${ym} 工具官方帳號成效月報】\n` +
    `📣 本月推播：${broadcastCount} / ${MAX_MONTHLY_BROADCASTS} 次（守「不常打擾」承諾）\n` +
    `🔗 工具關鍵字／連結點擊：${clicks} 次\n` +
    `🌟 許願提交：${wishes} 則｜公開／完工回覆：${wishReplies} 則\n` +
    `👋 新增好友：${follows}｜🚫 封鎖退訂：${unfollows}（本月變動封鎖率 ${blockRate}%）`
  );
}

/**
 * 每月推播守門函式（強制每月最多 2 次，避免打擾老師）
 */
function sendMonthlyBroadcast_(text, options) {
  const opts = options || {};
  const ym = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM');
  const props = PropertiesService.getScriptProperties();
  const key = 'BROADCAST_COUNT_' + ym;
  const used = parseInt(props.getProperty(key) || '0', 10) || 0;
  const gate = canSendMonthlyBroadcast_(used, opts.force === true);
  if (!gate.allowed) {
    return { status: 'blocked', message: gate.reason };
  }
  const res = UrlFetchApp.fetch('https://api.line.me/v2/bot/message/broadcast', {
    method: 'post',
    headers: {
      'Content-Type': 'application/json; charset=UTF-8',
      'Authorization': 'Bearer ' + LINE_ACCESS_TOKEN
    },
    payload: JSON.stringify({ messages: [{ type: 'text', text: normalizeToolUrls_(text) }] }),
    muteHttpExceptions: true
  });
  if (res.getResponseCode() !== 200) {
    return { status: 'error', code: res.getResponseCode(), message: res.getContentText() };
  }
  props.setProperty(key, String(used + 1));
  recordBotMetric_('broadcast_sent', ym, 'admin');
  return { status: 'ok', monthCount: used + 1, remaining: Math.max(0, MAX_MONTHLY_BROADCASTS - (used + 1)) };
}

/**
 * 建立官方六格圖文選單（透過 LINE Messaging API 建立結構，回傳 richMenuId 供上傳圖片並設為預設）
 */
function createOfficialRichMenu6Grid_() {
  const config = buildRichMenu6GridConfig_();
  const res = UrlFetchApp.fetch('https://api.line.me/v2/bot/richmenu', {
    method: 'post',
    headers: {
      'Content-Type': 'application/json; charset=UTF-8',
      'Authorization': 'Bearer ' + LINE_ACCESS_TOKEN
    },
    payload: JSON.stringify(config),
    muteHttpExceptions: true
  });
  return { code: res.getResponseCode(), body: res.getContentText(), config: config };
}

function runSetupAdminDigestTriggersFromMenu() {
  const msg = setupAdminDigestTriggers();
  try { SpreadsheetApp.getUi().alert(msg); } catch (e) {}
}

function runSendAdminDigestFromMenu() {
  const res = sendScheduledAdminDigest({ manual: true });
  try { SpreadsheetApp.getUi().alert(res.message); } catch (e) {}
}

function runSendDailyLineReportFromMenu() {
  const msg = sendDailyLineSummaryReport();
  try { SpreadsheetApp.getUi().alert(msg); } catch (e) {}
}

function showQASidebar() {
  const html = HtmlService.createHtmlOutputFromFile('Sidebar').setTitle('LINE Bot 問答快速新增工具').setWidth(350);
  SpreadsheetApp.getUi().showSidebar(html);
}

function getExistingSystems() {
  return getDynamicSystems();
}

function saveQAFromSidebar(formData) {
  try {
    const ss = getAppSpreadsheet();
    let sheet = ss.getSheetByName('QA');
    if (!sheet) {
      sheet = ss.insertSheet('QA');
      sheet.appendRow(['系統名稱', '功能分類', '內容說明', '圖片或GIF網址']);
    }
    sheet.appendRow([formData.systemName.trim(), formData.category.trim(), formData.content.trim(), (formData.imageUrl || '').trim()]);
    clearQACache();
    return { success: true, message: `✅ 成功新增【${formData.systemName} - ${formData.category}】！` };
  } catch (err) {
    return { success: false, message: `❌ 新增失敗：${err.message}` };
  }
}

function summarizeCodeWithGemini(rawCode) {
  if (!rawCode || !rawCode.trim()) return { success: false, message: '請先貼上內容！' };
  if (!GEMINI_API_KEY) return { success: false, message: '未設定 GEMINI_API_KEY！' };

  const prompt = `你是一位資深系統架構師。請將以下程式碼或手冊內容濃縮為 150 字內的條列純文字重點（嚴禁任何表情符號 Emoji）：\n\n${rawCode}`;
  const candidateModels = ["gemini-3.5-flash", "gemini-3.5-flash-lite", "gemini-flash-lite-latest", "gemini-3.8-flash"];
  for (const model of candidateModels) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${GEMINI_API_KEY}`;
      const res = UrlFetchApp.fetch(url, {
        method: 'post',
        contentType: 'application/json',
        payload: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
        muteHttpExceptions: true
      });
      if (res.getResponseCode() === 200) {
        const data = JSON.parse(res.getContentText());
        let text = data.candidates[0].content.parts[0].text;
        text = text.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]|\uD83C[\uDF00-\uDFFF]|\uD83D[\uDC00-\uDE4F\uDE80-\uDEF6]|\uD83E[\uDD00-\uDDFF]/g, '').trim();
        return { success: true, summarizedText: text };
      }
    } catch (e) {
      Logger.log(`[summarizeCodeWithGemini] 模型 ${model} 呼叫失敗: ${e.message}`);
    }
  }
  return { success: false, message: '提煉失敗，請檢視紀錄。' };
}
