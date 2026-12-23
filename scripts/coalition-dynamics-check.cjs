'use strict';

/*
 * v0.12 浏览器测试：
 * 1) 默认河口的联盟从冲突累积张力 → 下一届瓦解 → 旧成员与别的党重组；
 * 2) 默认开局长局里，普通扣分停在25，连续零通过可以突破25（修复“信任早已为0，僵局再扣也看不见”）。
 */
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright-core');

const EDGE = process.env.EDGE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = process.env.CW_URL || 'http://127.0.0.1:4318/dist/index.html';
const OUT = path.resolve(process.env.CW_SHOTS || path.join(__dirname, '..', 'shots'));
const assert = (cond, msg, value) => {
  if (!cond) throw new Error('ASSERT: ' + msg + (value !== undefined ? ' | got: ' + JSON.stringify(value) : ''));
  console.log('  ✔ ' + msg);
};
const getSaved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('constitution-workshop-v1') || 'null'));

async function toggleLanguage(page) {
  await Promise.all([
    page.waitForNavigation({ waitUntil: 'load', timeout: 10000 }),
    page.locator('#langBtn').click()
  ]);
  await page.waitForTimeout(850);
}

async function chineseLeftovers(page) {
  return page.evaluate(() => {
    const out = [];
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        const el = n.parentElement;
        if (!el || ['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(el.tagName) || el.closest('[data-i18n-skip]')) return 2;
        return /[\u4e00-\u9fff]/.test(n.nodeValue || '') ? 1 : 2;
      }
    });
    while (w.nextNode()) {
      const t = w.currentNode.nodeValue.replace(/\s+/g, ' ').trim();
      if (t) out.push(t);
    }
    return out;
  });
}

async function runOne(page) {
  await page.locator('#runTermBtn').click();
  await page.waitForTimeout(950);
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1100 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(`PAGEERROR ${err.message}`));
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`CONSOLE ${msg.text()}`); });
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForTimeout(800);

  console.log('1) 默认河口：联盟内部投票冲突累积张力，达到阈值后标记下届瓦解');
  await runOne(page);
  let saved = await getSaved(page);
  let report = saved.state.runtime.history[0];
  assert(report.coalitions[0].memberIds.join(',') === 'p_dawn,p_moss', '第1届紧凑联盟仍是启明党+青岚党');
  assert(report.coalitions[0].strain === 1, '第1届成员在一宗法案上分别赞成/反对，张力=1', report.coalitions[0].strain);
  let strainText = await page.locator('.coalition-card .coalition-strain').innerText();
  assert(strainText.includes('张力 1/10'), '观察台联盟卡显示张力 1/10', strainText);
  assert((await page.locator('.coalition-event').count()) === 0, '第1届没有破裂/重组事件');
  await runOne(page);
  await runOne(page);
  saved = await getSaved(page);
  report = saved.state.runtime.history[2];
  assert(report.coalitions[0].strain === 14 && report.coalitions[0].fracturePending === true, '第3届累计张力14，超过阈值10', report.coalitions[0]);
  strainText = await page.locator('.coalition-card .coalition-strain').innerText();
  assert(strainText.includes('张力 14/10') && strainText.includes('下届瓦解'), '报告提前显示“张力 14/10 · 下届瓦解”', strainText);

  console.log('2) 第4届：旧联盟瓦解，启明党与原本不在联盟的新声党重组');
  await runOne(page);
  saved = await getSaved(page);
  report = saved.state.runtime.history[3];
  assert(report.coalitions[0].memberIds.join(',') === 'p_dawn,p_voice', '第4届新联盟为启明党+新声党', report.coalitions[0].memberIds);
  assert(report.coalitions[0].seats === 15 && report.coalitions[0].strain === 3, '新联盟15席、初始张力3', report.coalitions[0]);
  assert(saved.state.runtime.coalitionBlocks['p_dawn|p_moss'] === 4, '旧搭档当届被禁止立即重组');
  assert(report.coalitionEvents.some((e) => e.type === 'fractured' && e.memberIds.join(',') === 'p_dawn,p_moss' && e.strain === 14), '报告 coalitionEvents 记录旧联盟破裂');
  assert(report.coalitionEvents.some((e) => e.type === 'formed' && e.memberIds.join(',') === 'p_dawn,p_voice'), '报告 coalitionEvents 记录新联盟形成');
  let entry = await page.locator('.coalition-entry .coalition-members').innerText();
  assert(entry.includes('启明党 + 新声党') && !entry.includes('青岚党'), '观察台联盟卡成员换成启明党+新声党', entry);
  const eventsText = await page.locator('.coalition-events').innerText();
  assert(eventsText.includes('联盟破裂：启明党 + 青岚党（张力 14）'), '观察台显示旧联盟破裂与张力', eventsText);
  assert(eventsText.includes('新联盟：启明党 + 新声党'), '观察台显示新联盟成立', eventsText);
  assert((await page.locator('.coalition-card .coalition-strain').innerText()).includes('张力 3/10'), '新联盟卡显示当前张力3/10');
  await page.screenshot({ path: path.join(OUT, '63-coalition-fracture.png') });

  await page.locator('.side-tab[data-tab="inspect"]').click();
  await page.waitForTimeout(350);
  const summary = await page.locator('.alliance-detail summary').innerText();
  assert(summary.includes('启明党 + 新声党') && !summary.includes('青岚党'), '检查器联盟摘要同步为新联盟', summary);
  assert(summary.includes('张力 3/10'), '检查器摘要显示张力3/10', summary);
  await page.locator('.alliance-detail summary').click();
  await page.waitForTimeout(150);
  const allianceDetail = await page.locator('.alliance-detail').innerText();
  assert(allianceDetail.includes('联盟不是永久婚姻'), '展开检查器解释联盟为何会瓦解');
  assert(allianceDetail.includes('张力达到阈值后') && allianceDetail.includes('另组新盟'), '说明写明达到阈值会瓦解/重组');

  console.log('3) 新联盟也有任期：不立刻跳回旧搭档，继续冲突后再重组');
  await page.locator('.side-tab[data-tab="observe"]').click();
  await page.waitForTimeout(250);
  await runOne(page);
  saved = await getSaved(page);
  report = saved.state.runtime.history[4];
  assert(report.coalitions[0].memberIds.join(',') === 'p_dawn,p_voice', '第5届未达阈值前保留在任联盟，不因席位少就换回青岚党');
  assert(report.coalitions[0].strain === 10 && report.coalitions[0].fracturePending === true, '第5届新联盟张力10，标下届瓦解');
  assert((await page.locator('.coalition-card .coalition-strain').innerText()).includes('张力 10/10'), '观察台显示新联盟也已到阈值');
  await runOne(page);
  saved = await getSaved(page);
  report = saved.state.runtime.history[5];
  assert(report.coalitions[0].memberIds.join(',') === 'p_dawn,p_moss', '第6届再度瓦解后，启明党与青岚党重新组盟');
  const events6 = await page.locator('.coalition-events').innerText();
  assert(events6.includes('联盟破裂：启明党 + 新声党（张力 10）') && events6.includes('新联盟：启明党 + 青岚党'), '第6届报告记录新一轮破裂/重组', events6);
  assert((await getSaved(page)).state.runtime.history.filter((r) => r.coalitionEvents && r.coalitionEvents.length).length >= 2, '六届内至少两次联盟变动事件');
  await page.screenshot({ path: path.join(OUT, '63-coalition-realign.png') });

  console.log('4) 英文联盟卡/检查器/破裂说明同步，无残留中文');
  await toggleLanguage(page);
  assert(await page.locator('html').getAttribute('lang') === 'en', '切换英文');
  const enCard = await page.locator('.coalition-card').innerText();
  assert(enCard.includes('Alliance broke up') && enCard.includes('New alliance'), '英文卡显示 Alliance broke up / New alliance');
  assert(enCard.includes('Strain') && enCard.includes('10'), '英文卡显示张力');
  const left = await chineseLeftovers(page);
  assert(left.length === 0, '英文动态联盟报告无残留中文' + (left.length ? ' -> ' + left.slice(0, 5).join(' || ') : ''));
  await toggleLanguage(page);

  console.log('5) 默认开局（全部选项关闭）长局：普通信任底25，连续零通过突破该底');
  await page.evaluate(() => {
    let s = window.PolityPresets.hekou();
    window.PolitySim.initRuntime(s);
    for (let i = 0; i < 61; i++) s = window.PolitySim.runTerm(s).state;
    localStorage.setItem('constitution-workshop-v1', JSON.stringify({ v: 1, templateId: null, tab: 'observe', observeTerm: null, state: s }));
  });
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(800);
  saved = await getSaved(page);
  assert(saved.state.runtime.term === 61, '预推演到默认河口第61届');
  assert(saved.state.runtime.trust === 25, '第61届普通扣分后信任停在25（未提前归零）', saved.state.runtime.trust);
  assert(saved.state.runtime.deadlockStreak === 1 && saved.state.runtime.history[60].trust.passed === 0, '第61届为首个零通过届（连续1，尚无额外百分比）');
  assert((await page.locator('.trust-score').innerText()) === '25', '界面信任分显示25');
  assert((await page.locator('.trust-term').filter({ hasText: '立法僵局' }).count()) === 0, '首个零通过届还不显示僵局分项');

  await runOne(page);
  saved = await getSaved(page);
  report = saved.state.runtime.history[61];
  let tr = report.trust;
  assert(report.term === 62 && tr.passed === 0, '再运行一届：默认河口第62届仍然零通过');
  assert(tr.before === 25 && tr.deadlockStreak === 2 && tr.deadlockPct === 40, '第62届触发连续2届40%');
  assert(tr.deadlockPenalty === -10 && tr.after === 15, '默认河口信任 25→15（−10）', tr);
  assert((await page.locator('.trust-score').innerText()) === '15', '界面信任分跌到15');
  let dead = page.locator('.trust-term').filter({ hasText: '立法僵局' });
  assert(await dead.count() === 1, '信任卡显示立法僵局分项');
  let deadText = await dead.innerText();
  assert(deadText.includes('连续2届零通过') && deadText.includes('−40%') && deadText.includes('−10'), '分项写明连续2届、−40%、−10', deadText);
  assert((await page.locator('.trust-card').innerText()).includes('25 → 15'), '信任卡显示 25 → 15');
  await page.screenshot({ path: path.join(OUT, '64-default-hekou-deadlock.png') });

  await runOne(page);
  saved = await getSaved(page);
  report = saved.state.runtime.history[62];
  tr = report.trust;
  assert(tr.deadlockStreak === 3 && tr.deadlockPct === 55 && tr.deadlockPenalty === -4 && tr.after === 3.2, '第63届额外扣55%，15→3.2', tr);
  assert((await page.locator('.trust-score').innerText()) === '3.2', '界面信任分继续跌到3.2');
  deadText = await page.locator('.trust-term').filter({ hasText: '立法僵局' }).innerText();
  assert(deadText.includes('连续3届零通过') && deadText.includes('−55%'), '第3届分项显示−55%', deadText);

  await runOne(page);
  saved = await getSaved(page);
  report = saved.state.runtime.history[63];
  tr = report.trust;
  assert(tr.deadlockStreak === 4 && tr.deadlockPenalty === 0 && tr.after === 0, '第64届信任已触底0；百分比惩罚无法再产生负分', tr);
  assert((await page.locator('.trust-score').innerText()) === '0', '界面信任分为0');
  dead = page.locator('.trust-term').filter({ hasText: '立法僵局' });
  assert(await dead.count() === 1, '信任触底后仍保留立法僵局分项，不假装没有发生');
  deadText = await dead.innerText();
  assert(deadText.includes('连续4届零通过') && deadText.includes('−55%') && deadText.includes('信任已触底'), '触底时明确写“信任已触底”', deadText);

  if (errors.length) {
    console.error('\n浏览器错误：');
    errors.forEach((e) => console.error(e));
    process.exitCode = 1;
  } else {
    console.log('\n浏览器控制台没有错误。');
  }
  await context.close();
  await browser.close();
}

main().catch((err) => { console.error(err); process.exit(1); });
