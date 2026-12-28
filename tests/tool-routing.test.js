const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Routing = require('../AppsScript/ToolRouting.js');

test('Rich Menu 6-grid matches required layout and bounds (2500x1686)', () => {
  const beforeExpiry = new Date('2026-12-22T12:00:00+08:00');
  const afterExpiry = new Date('2026-12-26T00:01:00+08:00');

  const cfgBefore = Routing.buildRichMenu6GridConfig_(beforeExpiry);
  assert.equal(cfgBefore.size.width, 2500);
  assert.equal(cfgBefore.size.height, 1686);
  assert.equal(cfgBefore.areas.length, 6);
  assert.equal(cfgBefore.areas[0].action.type, 'uri');
  assert.equal(cfgBefore.areas[0].action.uri, 'https://huabamagic.com');
  assert.deepEqual(
    cfgBefore.areas.slice(1).map(a => a.action.text),
    ['本週更新', '許願池', '季節活動', '常見問題', '關於華爸']
  );

  const cfgAfter = Routing.buildRichMenu6GridConfig_(afterExpiry);
  assert.equal(cfgAfter.areas[3].action.label, '季節活動');
});

test('Seasonal event automatically expires after 2026-12-25 and switches to next event', () => {
  const active = Routing.getActiveSeasonalEvent_(new Date('2026-12-25T20:00:00+08:00'), {});
  assert.equal(active.key, 'christmas_scratch');
  assert.equal(active.expired, false);

  const expired = Routing.getActiveSeasonalEvent_(new Date('2026-12-26T00:00:01+08:00'), {});
  assert.equal(expired.key, 'next_event');
  assert.equal(expired.expired, true);
  assert.ok(expired.title.includes('默契大考驗'));
  assert.ok(!expired.url.includes('vercel.app'));
});

test('Keyword fixed replies map all 7 subdomains to *.huabamagic.com with zero vercel.app links', () => {
  const cases = [
    ['OMR', 'https://omr.huabamagic.com'],
    ['答案卡讀卡', 'https://omr.huabamagic.com'],
    ['MakerFlow', 'https://makerflow.huabamagic.com'],
    ['自評互評', 'https://makerflow.huabamagic.com'],
    ['分組評分', 'https://makerflow.huabamagic.com'],
    ['同儕互評', 'https://makerflow.huabamagic.com'],
    ['創客市集', 'https://makerflow.huabamagic.com'],
    ['大屏班務', 'https://screen.huabamagic.com'],
    ['無線投屏', 'https://remote.huabamagic.com'],
    ['光學', 'https://lab.huabamagic.com'],
    ['水波槽', 'https://lab.huabamagic.com'],
    ['物理動畫', 'https://lab.huabamagic.com'],
    ['物理探究', 'https://physics.huabamagic.com'],
    ['physics-exp', 'https://physics.huabamagic.com'],
    ['軌跡', 'https://physics.huabamagic.com'],
    ['課堂遊戲', 'https://games.huabamagic.com'],
    ['千人互動', 'https://stage.huabamagic.com'],
    ['工具入口', 'https://huabamagic.com'],
    ['常見問題', 'https://huabamagic.com'],
    ['關於華爸', 'https://huabamagic.com']
  ];

  for (const [kw, expectedUrl] of cases) {
    const res = Routing.matchToolKeywordReply_(kw, new Date('2026-12-22T12:00:00+08:00'), {});
    assert.ok(res, `Keyword "${kw}" must return a fixed reply`);
    assert.ok(res.text.includes(expectedUrl), `Keyword "${kw}" reply must include ${expectedUrl}`);
    assert.ok(!/vercel\.app/i.test(res.text), `Keyword "${kw}" reply must not contain vercel.app`);
    assert.ok(!/魔術道具/.test(res.text), `Keyword "${kw}" reply must not contain magic prop store promo`);
  }
});

test('normalizeToolUrls_ converts all legacy vercel.app URLs to huabamagic.com subdomains', () => {
  const sample = [
    '入口 https://huahua-tools-portal.vercel.app/',
    '讀卡 https://scoringsystem-psi.vercel.app/',
    '班務 https://screenclassmanagement.vercel.app/?role=screen',
    '投屏 https://screen-remote.vercel.app',
    '物理 https://physics-portal-iota.vercel.app/',
    '實驗 https://physics-exp.vercel.app',
    '互評 https://makerflow-app.vercel.app/'
  ].join('\n');

  const out = Routing.normalizeToolUrls_(sample);
  assert.ok(!/vercel\.app/i.test(out), 'All vercel.app URLs must be replaced');
  assert.ok(out.includes('https://huabamagic.com'));
  assert.ok(out.includes('https://omr.huabamagic.com'));
  assert.ok(out.includes('https://screen.huabamagic.com'));
  assert.ok(out.includes('https://remote.huabamagic.com'));
  assert.ok(out.includes('https://lab.huabamagic.com'));
  assert.ok(out.includes('https://physics.huabamagic.com'));
  assert.ok(out.includes('https://makerflow.huabamagic.com'));
});

test('Monthly broadcast guard enforces max 2 broadcasts per month', () => {
  assert.equal(Routing.canSendMonthlyBroadcast_(0).allowed, true);
  assert.equal(Routing.canSendMonthlyBroadcast_(1).allowed, true);
  assert.equal(Routing.canSendMonthlyBroadcast_(2).allowed, false);
  assert.equal(Routing.canSendMonthlyBroadcast_(2, true).allowed, true);
});

test('Six menu actions all generate valid LINE Flex Message cards and 6-card carousel', () => {
  const carousel = Routing.buildSixCardCarousel_({ nowDate: new Date('2026-12-22T12:00:00+08:00') });
  assert.equal(carousel.type, 'flex');
  assert.equal(carousel.contents.type, 'carousel');
  assert.equal(carousel.contents.contents.length, 6);

  carousel.contents.contents.forEach((bubble, idx) => {
    assert.equal(bubble.type, 'bubble', `Card ${idx} must be a Flex bubble`);
    assert.ok(bubble.header && bubble.body && bubble.footer, `Card ${idx} must have header/body/footer`);
    const serialized = JSON.stringify(bubble);
    assert.ok(!/vercel\.app/i.test(serialized), `Card ${idx} must not contain vercel.app`);
    assert.ok(!/魔術道具賣場/.test(serialized), `Card ${idx} must not contain magic prop store`);
  });

  // Check seasonal card auto-switches after 2026-12-25
  const expiredCard = Routing.buildMenuActionCard_('seasonal', { nowDate: new Date('2026-12-26T00:01:00+08:00') });
  assert.ok(JSON.stringify(expiredCard).includes('默契大考驗'));

  // Check tools card includes MakerFlow button with label <= 20 chars
  const toolsCard = Routing.buildMenuActionCard_('tools', { nowDate: new Date('2026-12-28T09:00:00+08:00') });
  const toolButtons = toolsCard.body.contents.filter(c => c.type === 'button');
  toolButtons.forEach(btn => {
    assert.ok(btn.action.label.length <= 20, `Button label too long: ${btn.action.label}`);
  });
  const makerflowBtn = toolButtons.find(b => b.action.uri === 'https://makerflow.huabamagic.com');
  assert.ok(makerflowBtn, 'Tools card must include MakerFlow button');
  assert.equal(makerflowBtn.action.label, 'MakerFlow 自評互評');
});

test('Repository code has zero legacy vercel.app URLs, zero admin LINE push quota usage, and keeps magic performance invite', () => {
  const code = fs.readFileSync(path.join(__dirname, '..', 'AppsScript', '程式碼.js'), 'utf8');
  assert.ok(!/vercel\.app/i.test(code), '程式碼.js must not contain legacy vercel.app URLs');
  assert.ok(!/pushMessage\(\s*ADMIN_USER_ID/.test(code), 'Admin reports must use Email instead of LINE pushMessage');
  assert.ok(code.includes('sendDailyAdminEmailReport_'), 'Should include consolidated daily email report');
  assert.ok(code.includes('syncMakerFlowQA_'), 'Should include MakerFlow QA sync helper');
  assert.ok(code.includes('研習分享／魔術表演邀約'), 'Contact bubble should keep magic performance invitation');
  assert.ok(!/魔術道具賣場/.test(code), '程式碼.js must not contain magic prop store links');
});
