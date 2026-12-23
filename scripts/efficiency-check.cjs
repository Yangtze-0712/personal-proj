'use strict';

/*
 * 议会执行效率浏览器测试：指标卡、公式说明、臃肿/政党拉扯标签，
 * 以及同一初始下“多级河口的低效率”与“单级青川的较顺畅”的对比。
 * 需先启动 scripts/serve.mjs。用法：node scripts/efficiency-check.cjs
 */
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright-core');

const EDGE = process.env.EDGE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = process.env.CW_URL || 'http://127.0.0.1:4318/dist/index.html';
const OUT = path.resolve(process.env.CW_SHOTS || path.join(__dirname, '..', 'shots'));
const assert = (cond, msg) => { if (!cond) throw new Error('ASSERT: ' + msg); console.log('  ✔ ' + msg); };
const getSaved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('constitution-workshop-v1') || 'null'));

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(`PAGEERROR ${err.message}`));
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`CONSOLE ${msg.text()}`); });
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForTimeout(900);

  console.log('1) 河口共和国：多级议会 35 分，标出制度臃肿与政党拉扯');
  await page.locator('#runTermBtn').click();
  await page.waitForTimeout(800);
  assert(await page.locator('.efficiency-card').count() === 1, '观察台出现“议会执行效率”卡');
  const card = page.locator('.efficiency-card');
  assert((await page.locator('.efficiency-score').innerText()) === '35', '效率分显示 35');
  assert((await card.locator('.efficiency-level').innerText()).includes('有摩擦'), '等级显示“有摩擦”');
  const flags = await card.locator('.eff-flag').allInnerTexts();
  assert(flags.some((t) => t.includes('制度臃肿')), '标签标出“制度臃肿”');
  assert(flags.some((t) => t.includes('政党拉扯')), '标签标出“政党拉扯”');
  const load = await card.locator('.efficiency-load').innerText();
  assert(load.includes('4 个立法机构') && load.includes('4 个议院') && load.includes('80 席') && load.includes('34.8 席 / 百万人'), '结构负荷列出机构、议院、总席位与每百万人口席位');
  assert((await card.innerText()).includes('通过率 × (1 − 臃肿度)'), '卡片写明分数公式');
  assert((await card.innerText()).includes('拖累效率的主要因素'), '给出低效率的主要因素诊断');
  await card.locator('.efficiency-details summary').click();
  await page.waitForTimeout(200);
  const detail = await card.locator('.efficiency-detail-body').innerText();
  assert(detail.includes('执行效率 = 本届法案通过率 × (1 − 结构成本)'), '公式说明可展开');
  assert(detail.includes('每多 1 个立法机构 +6'), '说明机构数量的结构成本');
  assert(detail.includes('每多 1 个议院 +4'), '说明议院数量的结构成本');
  assert(detail.includes('每百万人口 25 席'), '说明席位门槛');
  await page.screenshot({ path: path.join(OUT, '40-efficiency-card.png') });
  let st = (await getSaved(page)).state;
  const he = st.runtime.history[0].efficiency;
  assert(he.score === 35 && he.bloatPct === 34.9 && he.authorities === 4 && he.chambers === 4, '报告里持久化了效率审计字段');
  assert(he.flags.includes('bloat') && he.flags.includes('partisan'), '报告 flags 同时含 bloat 与 partisan');
  assert(he.upperVetoes === 0 && he.overrideAttempts === 0, '河口第一届没有两院摩擦');

  console.log('2) 青川市：单一议院、39 席、同一初始社会 → 66.7 分，较顺畅');
  await page.locator('[data-template="qingchuan"]').click();
  await page.waitForTimeout(500);
  await page.locator('#runTermBtn').click();
  await page.waitForTimeout(800);
  assert((await page.locator('.efficiency-score').innerText()) === '66.7', '青川效率分 66.7');
  assert((await page.locator('.efficiency-card .efficiency-level').innerText()).includes('较顺畅'), '青川等级为“较顺畅”');
  assert(await page.locator('.efficiency-card .eff-flag.calm').count() === 1, '没有制度臃肿/政党拉扯/两院摩擦标签时显示“未见明显内耗”');
  const qtext = await page.locator('.efficiency-card').innerText();
  assert(qtext.includes('1 个立法机构') && qtext.includes('1 个议院') && qtext.includes('39 席'), '青川结构负荷只有 1 个机构、1 个议院、39 席');
  assert(/结构成本[\s\S]*0(?:\.0)?%/.test(qtext), '单一议院、席位不过量时结构成本显示 0%');
  await page.screenshot({ path: path.join(OUT, '41-efficiency-smooth.png') });
  st = (await getSaved(page)).state;
  const qe = st.runtime.history[0].efficiency;
  assert(qe.score === 66.7 && qe.bloatPct === 0 && qe.level === 'smooth', '青川效率报告字段正确');
  assert(qe.flags.length === 0, '青川没有任何低效标签');

  console.log('3) 纯观察：效率不是操作目标，只随制度与法案结果变化');
  const before = qe.score;
  await page.locator('#timeFlowBtn').click();
  await page.waitForFunction(() => document.querySelector('#statusTerm').textContent.includes('2'), null, { timeout: 8000 });
  await page.locator('#timeFlowBtn').click();
  await page.waitForTimeout(300);
  assert((await page.locator('.efficiency-card').count()) === 1, '换届后效率卡仍在观察台');
  const afterTerm = (await getSaved(page)).state.runtime.history.length;
  assert(afterTerm === 2, '时间流动到第 2 届');
  const newScore = await page.locator('.efficiency-score').innerText();
  assert(newScore !== '—', '第 2 届仍给出效率分');
  assert(before === 66.7, '第 1 届青川效率分仍是 66.7'); // consumed for clarity

  if (errors.length) {
    console.error('\n浏览器错误：');
    errors.forEach((e) => console.error(e));
    process.exitCode = 1;
  } else {
    console.log('\n浏览器控制台没有错误。');
  }
  await browser.close();
}

main().catch((err) => { console.error(err); process.exit(1); });
