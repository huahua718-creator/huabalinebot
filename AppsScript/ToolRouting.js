/**
 * ============================================================================
 * 華爸工具官方帳號 (@386strll) — 網址對齊、六格圖文選單、季節活動與關鍵字路由模組
 * 定位：回訪／通知通道（工具統一在 huabamagic.com，完整教學在各專案 GitHub README）
 * 注意：此帳號與魔術道具 LINE 完全分開，嚴禁放入任何魔術道具／賣場入口。
 * ============================================================================
 */

var OFFICIAL_PORTAL_URL = 'https://huabamagic.com';
var CHRISTMAS_EVENT_EXPIRY_ISO = '2026-12-25T23:59:59+08:00';
var MAX_MONTHLY_BROADCASTS = 2;

var TOOL_CATALOG = [
  {
    key: 'omr',
    name: 'OMR 答案卡讀卡系統',
    url: 'https://omr.huabamagic.com',
    summary: '手機掃描答案卡自動計分、試題分析與 PDF 試卷選項重排，免安裝直接用。',
    keywords: ['omr', '讀卡', '答案卡', '答案卡讀卡', '讀卡機', '改考卷']
  },
  {
    key: 'makerflow',
    name: 'MakerFlow 自評互評',
    url: 'https://makerflow.huabamagic.com',
    summary: '多元選修與創客課程分組評分、QR 掃碼自評互評防灌票、組內貢獻係數防搭便車，評分直接回存教師成績系統。',
    keywords: ['makerflow', 'maker', '自評互評', '分組評分', '同儕互評', '創客市集', '互評', '自評', '專題評分', '多元選修']
  },
  {
    key: 'screen',
    name: '大屏班務系統',
    url: 'https://screen.huabamagic.com',
    summary: '教室大屏整合座位表、每日聯絡簿、作業缺交與抽籤計時，大屏與手機即時同步。',
    keywords: ['大屏', '班務', '大屏班務', '智慧大屏', '座位表', '聯絡簿', '缺交']
  },
  {
    key: 'remote',
    name: '無線投屏互動助手',
    url: 'https://remote.huabamagic.com',
    summary: '手機掃碼即時投屏、倒數計時與遠端遙控教室大屏，上課走動也能操作。',
    keywords: ['投屏', '無線投屏', 'remote', '遙控', '手機投屏']
  },
  {
    key: 'physics',
    name: 'Physics-EXP 物理探究實驗室',
    url: 'https://physics.huabamagic.com',
    summary: '慢動作軌跡追蹤、拋物線擬合與五大手機感測器即時實驗，支援多機同台疊圖。',
    keywords: ['physics', 'physics-exp', '物理探究', '軌跡', '感測器', '運動軌跡', '探究實驗']
  },
  {
    key: 'lab',
    name: '物理教學模擬動畫大廳 (Lab)',
    url: 'https://lab.huabamagic.com',
    summary: '光學凸凹透鏡成像、水波槽干涉繞射、力學與電磁學互動模擬動畫，開啟即示範。',
    keywords: ['lab', '物理動畫', '光學', '水波', '水波槽', '模擬動畫', '透鏡', '干涉', '繞射', '物理', '實驗室']
  },
  {
    key: 'games',
    name: '課堂互動遊戲平台',
    url: 'https://games.huabamagic.com',
    summary: '課堂多人即時對戰、互動派對與雙人默契大考驗，免下載掃碼即玩。',
    keywords: ['遊戲', '對戰', '課堂遊戲', '默契', '默契大考驗', '雙人默契', '默契遊戲', 'games']
  },
  {
    key: 'stage',
    name: '千人現場即時互動系統',
    url: 'https://stage.huabamagic.com',
    summary: '演講、研習與校慶大場互動投票、即時彈幕與抽獎，免裝 App 掃碼參與。',
    keywords: ['舞台', '千人互動', '現場互動', '彈幕', 'stage', '研習互動']
  }
];

/**
 * 判斷聖誕刮刮樂期間限定活動是否仍在效期內（2026-12-25 23:59:59+08:00 到期）
 */
function isChristmasEventActive_(nowDate) {
  const now = nowDate instanceof Date ? nowDate : new Date();
  const expiry = new Date(CHRISTMAS_EVENT_EXPIRY_ISO);
  return now.getTime() <= expiry.getTime();
}

/**
 * 取得目前有效之「季節活動」資訊（2026-12-25 到期後自動切換至默契大考驗或 Script Property 設定之下一活動）
 */
function getActiveSeasonalEvent_(nowDate, scriptProps) {
  const props = scriptProps || (typeof SCRIPT_PROPS !== 'undefined' ? SCRIPT_PROPS : {});
  if (isChristmasEventActive_(nowDate)) {
    const scratchUrl = props['SCRATCH_CARD_LIFF_URL']
      || (props['SCRATCH_CARD_LIFF_ID'] ? ('https://liff.line.me/' + props['SCRATCH_CARD_LIFF_ID']) : 'https://games.huabamagic.com');
    return {
      key: 'christmas_scratch',
      badge: '期間限定至 2026-12-25',
      title: '🎄 專屬照片刮刮樂（聖誕限定）',
      description: '上傳專屬照片或選內建插圖，做出會下雪、有音樂的電子刮刮樂送給同事與朋友！',
      url: scratchUrl,
      expired: false
    };
  }
  const nextTitle = props['NEXT_SEASONAL_EVENT_TITLE'] || '💘 雙人默契大考驗';
  const nextDesc = props['NEXT_SEASONAL_EVENT_DESC'] || '聖誕刮刮樂已圓滿結束！歡迎改玩「雙人默契大考驗」或前往互動遊戲平台，免安裝掃碼即玩。';
  const nextUrl = props['NEXT_SEASONAL_EVENT_URL']
    || props['COUPLE_GAME_LIFF_URL']
    || 'https://games.huabamagic.com';
  return {
    key: 'next_event',
    badge: '本期推薦活動',
    title: nextTitle,
    description: nextDesc,
    url: nextUrl,
    expired: true
  };
}

/**
 * 圖文選單六格標準定義（2500 x 1686，3 欄 x 2 列）
 * 工具入口(huabamagic.com)／本週更新／許願池／季節活動／常見問題／關於華爸
 */
function buildRichMenu6GridConfig_(nowDate) {
  const seasonalLabel = isChristmasEventActive_(nowDate) ? '季節活動(聖誕限定)' : '季節活動';
  return {
    size: { width: 2500, height: 1686 },
    selected: true,
    name: 'huaba_tools_6grid_v2',
    chatBarText: '🧰 工具入口與選單',
    areas: [
      {
        bounds: { x: 0, y: 0, width: 833, height: 843 },
        action: { type: 'uri', label: '工具入口', uri: OFFICIAL_PORTAL_URL }
      },
      {
        bounds: { x: 833, y: 0, width: 834, height: 843 },
        action: { type: 'message', label: '本週更新', text: '本週更新' }
      },
      {
        bounds: { x: 1667, y: 0, width: 833, height: 843 },
        action: { type: 'message', label: '許願池', text: '許願池' }
      },
      {
        bounds: { x: 0, y: 843, width: 833, height: 843 },
        action: { type: 'message', label: seasonalLabel, text: '季節活動' }
      },
      {
        bounds: { x: 833, y: 843, width: 834, height: 843 },
        action: { type: 'message', label: '常見問題', text: '常見問題' }
      },
      {
        bounds: { x: 1667, y: 843, width: 833, height: 843 },
        action: { type: 'message', label: '關於華爸', text: '關於華爸' }
      }
    ]
  };
}

/**
 * 將舊版 *.vercel.app 網址自動轉換為對應的新網域 (*.huabamagic.com)
 */
function normalizeToolUrls_(text) {
  if (!text) return '';
  let out = String(text);
  const replacements = [
    [/https?:\/\/huahua-tools-portal\.vercel\.app\/?/gi, 'https://huabamagic.com'],
    [/https?:\/\/scoringsystem-psi\.vercel\.app\/?/gi, 'https://omr.huabamagic.com'],
    [/https?:\/\/screenclass(?:management)?\.vercel\.app\/?(?:\?role=screen)?/gi, 'https://screen.huabamagic.com'],
    [/https?:\/\/screen-remote\.vercel\.app\/?/gi, 'https://remote.huabamagic.com'],
    [/https?:\/\/physics-portal-iota\.vercel\.app\/?/gi, 'https://lab.huabamagic.com'],
    [/https?:\/\/physics-exp\.vercel\.app\/?/gi, 'https://physics.huabamagic.com'],
    [/https?:\/\/ampere-right-hand-3d\.vercel\.app\/?/gi, 'https://lab.huabamagic.com'],
    [/https?:\/\/makerflow[a-z0-9-]*\.vercel\.app\/?/gi, 'https://makerflow.huabamagic.com'],
    [/https?:\/\/[a-z0-9-]+\.vercel\.app\/?/gi, 'https://huabamagic.com']
  ];
  replacements.forEach(pair => {
    out = out.replace(pair[0], pair[1]);
  });
  return out;
}

/**
 * 關鍵字極速固定回覆路由器（回傳 null 表示不屬固定關鍵字，交由 QA 或 AI 處理）
 */
function matchToolKeywordReply_(rawMessage, nowDate, scriptProps) {
  const msg = String(rawMessage || '').trim();
  if (!msg) return null;
  const lower = msg.toLowerCase();

  // 六格選單固定關鍵字
  if (['工具入口', '入口網站', '所有工具', '網址', 'huabamagic'].includes(lower)) {
    const lines = TOOL_CATALOG.map(t => `• ${t.name}：${t.url}`).join('\n');
    return {
      matchedKey: 'menu_portal',
      metricLabel: '工具入口',
      text: `🧰【華爸的數位工具入口】\n主站：${OFFICIAL_PORTAL_URL}\n\n主力工具直達連結：\n${lines}\n\n📖 詳細安裝與設定教學請見各專案 GitHub README；有新工具想法歡迎點「許願池」！`,
      quickButtons: ['本週更新', '許願池', '常見問題', '季節活動']
    };
  }

  if (['常見問題', 'faq', '使用說明', '怎麼用'].includes(lower)) {
    return {
      matchedKey: 'menu_faq',
      metricLabel: '常見問題',
      text:
        `❓【常見問題 FAQ】\n\n` +
        `1️⃣ 工具都要付費或安裝嗎？\n全部免費、免安裝，打開瀏覽器就能用：${OFFICIAL_PORTAL_URL}\n\n` +
        `2️⃣ 完整教學與開源設定檔在哪裡？\n本官方帳號定位為「回訪與更新通知通道」，完整設定教學與原始碼皆整理於各專案 GitHub README。\n\n` +
        `3️⃣ 遇到問題或想許願新功能？\n直接輸入工具關鍵字（例如：OMR、自評互評、大屏、投屏、物理、實驗室、遊戲、舞台），或點下方「許願池」告訴華爸！`,
      quickButtons: ['工具入口', '許願池', '本週更新', '關於華爸']
    };
  }

  if (['關於華爸', '關於', '你是誰'].includes(lower)) {
    return {
      matchedKey: 'menu_about',
      metricLabel: '關於華爸',
      text:
        `👨‍🏫【關於華爸】\n\n` +
        `我是華爸，一位物理老師。\n` +
        `核心理念：「把時間還給教學，把魔法留給課堂」。\n\n` +
        `本 LINE 官方帳號（@386strll）專注提供免費教學與班務數位工具的回訪入口、許願回饋與更新通知（每月最多推播 1～2 次，不常打擾）。\n\n` +
        `🌐 工具總入口：${OFFICIAL_PORTAL_URL}\n` +
        `💻 開源教學文件：https://github.com/huahua718-creator`,
      quickButtons: ['工具入口', '本週更新', '許願池', '常見問題']
    };
  }

  if (['季節活動', '活動', '刮刮樂', '聖誕刮刮樂', '照片刮刮樂', '專屬照片刮刮樂'].includes(lower)) {
    const ev = getActiveSeasonalEvent_(nowDate, scriptProps);
    return {
      matchedKey: 'menu_seasonal',
      metricLabel: '季節活動_' + ev.key,
      seasonalEvent: ev,
      text:
        `🎉【季節活動｜${ev.badge}】\n\n` +
        `${ev.title}\n${ev.description}\n\n` +
        `👉 立即體驗：${ev.url}`,
      quickButtons: ['工具入口', '本週更新', '許願池', '常見問題']
    };
  }

  // 七大子網域工具關鍵字比對（先完全比對，再取最長關鍵字子字串比對，避免「物理探究」誤中「物理」）
  let matchedTool = null;
  for (let i = 0; i < TOOL_CATALOG.length; i++) {
    const tool = TOOL_CATALOG[i];
    if (tool.keywords.some(kw => lower === kw.toLowerCase())) {
      matchedTool = tool;
      break;
    }
  }
  if (!matchedTool && lower.length <= 12) {
    let bestLen = 0;
    for (let i = 0; i < TOOL_CATALOG.length; i++) {
      const tool = TOOL_CATALOG[i];
      tool.keywords.forEach(kw => {
        const kwLower = kw.toLowerCase();
        if (lower.includes(kwLower) && kwLower.length > bestLen) {
          bestLen = kwLower.length;
          matchedTool = tool;
        }
      });
    }
  }
  if (matchedTool) {
    return {
      matchedKey: 'tool_' + matchedTool.key,
      metricLabel: 'tool_' + matchedTool.key,
      tool: matchedTool,
      text:
        `🚀【${matchedTool.name}】\n` +
        `${matchedTool.summary}\n\n` +
        `👉 直接開啟：${matchedTool.url}\n` +
        `🧰 全部工具總入口：${OFFICIAL_PORTAL_URL}\n` +
        `📖 進階設定請見 GitHub README；若有建議歡迎點「許願池」！`,
      quickButtons: ['工具入口', '許願池', '常見問題', '本週更新']
    };
  }

  return null;
}

/**
 * 檢查本月推播是否仍在「每月最多 2 次」守門上限內
 */
function canSendMonthlyBroadcast_(currentCount, force) {
  if (force === true) return { allowed: true, remaining: Math.max(0, MAX_MONTHLY_BROADCASTS - currentCount) };
  const used = parseInt(currentCount, 10) || 0;
  if (used >= MAX_MONTHLY_BROADCASTS) {
    return {
      allowed: false,
      remaining: 0,
      reason: `本月已推播 ${used} 次，已達每月上限（${MAX_MONTHLY_BROADCASTS} 次，守「不常打擾」承諾）。`
    };
  }
  return { allowed: true, remaining: MAX_MONTHLY_BROADCASTS - used };
}

/**
 * 產出 AI 客服用的權威工具連結表（防止幻覺網址或功能）
 */
function buildAuthoritativeToolsPrompt_() {
  return [
    `主入口：${OFFICIAL_PORTAL_URL}`,
    ...TOOL_CATALOG.map(t => `- ${t.name}：${t.url}（${t.summary}）`)
  ].join('\n');
}

/**
 * 建構六格圖文選單對應之 6 張精美 LINE Flex Message 卡片
 * @param {string} cardKey 'tools' | 'weekly' | 'wish' | 'seasonal' | 'faq' | 'about'
 * @param {Object} options { nowDate, scriptProps, weeklyHighlights }
 */
function buildMenuActionCard_(cardKey, options) {
  var opts = options || {};
  var nowDate = opts.nowDate;
  var scriptProps = opts.scriptProps;

  if (cardKey === 'tools') {
    var toolButtons = TOOL_CATALOG.map(function (t) {
      return {
        type: 'button',
        style: 'secondary',
        height: 'sm',
        action: {
          type: 'uri',
          label: t.name.slice(0, 20),
          uri: t.url
        }
      };
    });
    return {
      type: 'bubble',
      size: 'kilo',
      header: {
        type: 'box',
        layout: 'vertical',
        backgroundColor: '#D97706',
        paddingAll: '14px',
        contents: [
          { type: 'text', text: 'MAIN PORTAL', size: 'xxs', color: '#FEF3C7', weight: 'bold' },
          { type: 'text', text: '🧰 華爸的數位工具入口', size: 'md', weight: 'bold', color: '#FFFFFF', margin: 'xs' }
        ]
      },
      body: {
        type: 'box',
        layout: 'vertical',
        spacing: 'xs',
        paddingAll: '14px',
        contents: [
          { type: 'text', text: '全部免費免安裝，點選下方子網域直達：', size: 'xs', color: '#475569', wrap: true, margin: 'none' }
        ].concat(toolButtons)
      },
      footer: {
        type: 'box',
        layout: 'vertical',
        paddingAll: '12px',
        contents: [
          {
            type: 'button',
            style: 'primary',
            color: '#0F172A',
            height: 'sm',
            action: { type: 'uri', label: '🚀 開啟 huabamagic.com', uri: OFFICIAL_PORTAL_URL }
          }
        ]
      }
    };
  }

  if (cardKey === 'weekly') {
    var highlights = Array.isArray(opts.weeklyHighlights) && opts.weeklyHighlights.length > 0
      ? opts.weeklyHighlights.join('\n')
      : '• 🆕 新工具「MakerFlow 自評互評」上線：makerflow.huabamagic.com\n• 全系列工具啟用專屬網域 *.huabamagic.com\n• OMR 讀卡、大屏班務與物理實驗室持續優化';
    return {
      type: 'bubble',
      size: 'kilo',
      header: {
        type: 'box',
        layout: 'vertical',
        backgroundColor: '#0284C7',
        paddingAll: '14px',
        contents: [
          { type: 'text', text: 'WEEKLY UPDATE', size: 'xxs', color: '#E0F2FE', weight: 'bold' },
          { type: 'text', text: '🆕 本週更新快報', size: 'md', weight: 'bold', color: '#FFFFFF', margin: 'xs' }
        ]
      },
      body: {
        type: 'box',
        layout: 'vertical',
        spacing: 'sm',
        paddingAll: '16px',
        contents: [
          { type: 'text', text: highlights, size: 'xs', color: '#1E293B', wrap: true },
          { type: 'text', text: '📖 完整更新與教學請見各專案 GitHub README', size: 'xxs', color: '#64748B', wrap: true, margin: 'md' }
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
            color: '#0284C7',
            height: 'sm',
            action: { type: 'uri', label: '🧰 前往 huabamagic.com', uri: OFFICIAL_PORTAL_URL }
          },
          {
            type: 'button',
            style: 'secondary',
            height: 'sm',
            action: { type: 'message', label: '🌟 前往許願池', text: '許願池' }
          }
        ]
      }
    };
  }

  if (cardKey === 'wish') {
    return {
      type: 'bubble',
      size: 'kilo',
      header: {
        type: 'box',
        layout: 'vertical',
        backgroundColor: '#DB2777',
        paddingAll: '14px',
        contents: [
          { type: 'text', text: 'WISH POOL', size: 'xxs', color: '#FCE7F3', weight: 'bold' },
          { type: 'text', text: '🌟 華爸工具許願池', size: 'md', weight: 'bold', color: '#FFFFFF', margin: 'xs' }
        ]
      },
      body: {
        type: 'box',
        layout: 'vertical',
        spacing: 'sm',
        paddingAll: '16px',
        contents: [
          { type: 'text', text: '想要新的教學或班務自動化工具嗎？', size: 'sm', weight: 'bold', color: '#0F172A', wrap: true },
          { type: 'text', text: '• 新工具線索會即時回報給華爸評估\n• 每週彙整回饋，採用後公開回覆\n• 也可到網頁許願牆查看大家的心願', size: 'xs', color: '#475569', wrap: true }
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
            color: '#DB2777',
            height: 'sm',
            action: { type: 'message', label: '✍️ 直接在 LINE 許願', text: '我要許願' }
          },
          {
            type: 'button',
            style: 'secondary',
            height: 'sm',
            action: { type: 'uri', label: '🌐 看網頁許願牆', uri: OFFICIAL_PORTAL_URL }
          }
        ]
      }
    };
  }

  if (cardKey === 'seasonal') {
    var ev = getActiveSeasonalEvent_(nowDate, scriptProps);
    var headerBg = ev.key === 'christmas_scratch' ? '#DC2626' : '#E11D48';
    return {
      type: 'bubble',
      size: 'kilo',
      header: {
        type: 'box',
        layout: 'vertical',
        backgroundColor: headerBg,
        paddingAll: '14px',
        contents: [
          { type: 'text', text: 'SEASONAL EVENT · ' + ev.badge, size: 'xxs', color: '#FEF2F2', weight: 'bold' },
          { type: 'text', text: ev.title, size: 'md', weight: 'bold', color: '#FFFFFF', margin: 'xs', wrap: true }
        ]
      },
      body: {
        type: 'box',
        layout: 'vertical',
        spacing: 'sm',
        paddingAll: '16px',
        contents: [
          { type: 'text', text: ev.description, size: 'xs', color: '#334155', wrap: true }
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
            color: headerBg,
            height: 'sm',
            action: { type: 'uri', label: '🎉 立即體驗活動', uri: ev.url }
          },
          {
            type: 'button',
            style: 'secondary',
            height: 'sm',
            action: { type: 'uri', label: '🧰 看全部免費工具', uri: OFFICIAL_PORTAL_URL }
          }
        ]
      }
    };
  }

  if (cardKey === 'faq') {
    return {
      type: 'bubble',
      size: 'kilo',
      header: {
        type: 'box',
        layout: 'vertical',
        backgroundColor: '#059669',
        paddingAll: '14px',
        contents: [
          { type: 'text', text: 'QUICK FAQ', size: 'xxs', color: '#D1FAE5', weight: 'bold' },
          { type: 'text', text: '❓ 常見問題 FAQ', size: 'md', weight: 'bold', color: '#FFFFFF', margin: 'xs' }
        ]
      },
      body: {
        type: 'box',
        layout: 'vertical',
        spacing: 'sm',
        paddingAll: '16px',
        contents: [
          { type: 'text', text: '1️⃣ 免費免安裝：打開 huabamagic.com 即用。\n2️⃣ 完整教學：各專案原始碼與設定步驟在 GitHub README。\n3️⃣ 找不到功能或想提建議：請直接點下方「許願池」！', size: 'xs', color: '#1E293B', wrap: true }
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
            color: '#059669',
            height: 'sm',
            action: { type: 'uri', label: '🧰 開啟工具入口', uri: OFFICIAL_PORTAL_URL }
          },
          {
            type: 'button',
            style: 'secondary',
            height: 'sm',
            action: { type: 'message', label: '🌟 前往許願池', text: '許願池' }
          }
        ]
      }
    };
  }

  // about
  return {
    type: 'bubble',
    size: 'kilo',
    header: {
      type: 'box',
      layout: 'vertical',
      backgroundColor: '#7C3AED',
      paddingAll: '14px',
      contents: [
        { type: 'text', text: 'ABOUT HUABA', size: 'xxs', color: '#EDE9FE', weight: 'bold' },
        { type: 'text', text: '👨‍🏫 關於華爸', size: 'md', weight: 'bold', color: '#FFFFFF', margin: 'xs' }
      ]
    },
    body: {
      type: 'box',
      layout: 'vertical',
      spacing: 'sm',
      paddingAll: '16px',
      contents: [
        { type: 'text', text: '華爸，一位物理老師。\n「把時間還給教學，把魔法留給課堂」', size: 'sm', weight: 'bold', color: '#0F172A', wrap: true },
        { type: 'text', text: '本帳號（@386strll）為免費工具回訪與更新通知通道，每月最多推播 1～2 次。歡迎教學研習分享與魔術表演邀約！', size: 'xs', color: '#475569', wrap: true }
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
          color: '#7C3AED',
          height: 'sm',
          action: { type: 'message', label: '📩 留言／邀約華爸', text: '留言給管理員' }
        },
        {
          type: 'button',
          style: 'secondary',
          height: 'sm',
          action: { type: 'uri', label: '💻 GitHub 開源教學', uri: 'https://github.com/huahua718-creator' }
        }
      ]
    }
  };
}

/**
 * 建構六格動作對應之 6 張橫滑 Flex Carousel 卡片（follow / 選單 / 主選單 一次展示）
 */
function buildSixCardCarousel_(options) {
  var keys = ['tools', 'weekly', 'wish', 'seasonal', 'faq', 'about'];
  return {
    type: 'flex',
    altText: '華爸的數位工具｜工具入口、本週更新、許願池、季節活動、常見問題與關於華爸',
    contents: {
      type: 'carousel',
      contents: keys.map(function (k) { return buildMenuActionCard_(k, options); })
    }
  };
}

if (typeof module === 'object' && module.exports) {
  module.exports = {
    OFFICIAL_PORTAL_URL,
    CHRISTMAS_EVENT_EXPIRY_ISO,
    MAX_MONTHLY_BROADCASTS,
    TOOL_CATALOG,
    isChristmasEventActive_,
    getActiveSeasonalEvent_,
    buildRichMenu6GridConfig_,
    normalizeToolUrls_,
    matchToolKeywordReply_,
    canSendMonthlyBroadcast_,
    buildAuthoritativeToolsPrompt_,
    buildMenuActionCard_,
    buildSixCardCarousel_
  };
}
