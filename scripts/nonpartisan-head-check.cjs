'use strict';

/*
 * v0.13.3 无党派礼仪性元首浏览器测试：
 * 仅议会制显示开关；勾选后议会选出无党派共识候选人，执政联盟/政府首脑不受影响；
 * 英文界面显示 Nonpartisan；切回总统制自动关闭并隐藏。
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

  console.log('1) 无党派元首开关只在议会制显示，默认关闭');
  await page.locator('.executive-block').click();
  await page.waitForTimeout(700);
  let saved = await getSaved(page);
  assert(saved.state.executive.allowIndependentHeadOfState === false, '行政默认配置中无党派元首选项默认关闭');
  assert(await page.locator('#f-exec-independent-head').count() === 0, '总统制下不显示无党派元首开关');
  await page.locator('#f-exec-regime').selectOption('parliamentary');
  await page.waitForTimeout(700);
  saved = await getSaved(page);
  assert(saved.state.executive.regime === 'parliamentary', '切换到议会制');
  assert(await page.locator('#f-exec-independent-head').count() === 1, '议会制下出现「允许选举无党派元首」开关');
  assert(!(await page.locator('#f-exec-independent-head').isChecked()), '议会制下选项默认也不勾选');
  const settingText = await page.locator('#panel').innerText();
  assert(settingText.includes('允许选举无党派元首') && settingText.includes('无党派共识候选人'), '界面说明无党派共识候选人的议院中位纲领规则');

  console.log('2) 开启后第1届议会选出无党派礼仪性元首，执政党团不变');
  await page.locator('#f-exec-independent-head').check();
  await page.waitForTimeout(700);
  saved = await getSaved(page);
  assert(saved.state.executive.allowIndependentHeadOfState === true, '勾选后写入 allowIndependentHeadOfState=true');
  assert(saved.state.runtime.term === 0, '修改规则会重置推演');
  await page.locator('#runTermBtn').click();
  await page.waitForTimeout(900);
  saved = await getSaved(page);
  const g = saved.state.runtime.history[0].government;
  const he = g.elections.headOfState;
  assert(g.headOfState.independent === true, '第1届礼仪性国家元首是无党派人士');
  assert(g.headOfState.partyId === null && g.headOfState.independentName === '无党派人士', '国家元首不属于任何政党');
  assert(he.winnerIndependent === true && he.rounds.length === 1 && he.rounds[0].candidates[0].votes === 27, '默认河口：无党派共识候选人在首轮以27席过半当选');
  assert(g.headPartyId === 'p_dawn' && JSON.stringify(g.cabinetMemberIds) === JSON.stringify(['p_dawn', 'p_moss']), '政府首脑与执政党团仍由责任院政党组成，不受无党派元首影响');
  const cardText = await page.locator('#panel .government-card').innerText();
  assert(cardText.includes('无党派人士') && cardText.includes('启明党') && cardText.includes('青岚党'), '政府卡显示无党派国家元首及原执政党团');
  const note = await page.locator('.gov-election-note').innerText();
  assert(note.includes('无党派人士') && note.includes('礼仪性国家元首'), '政府卡选举注记说明议会选出无党派礼仪性元首', note);
  await page.screenshot({ path: path.join(OUT, '67-nonpartisan-head-of-state.png') });

  console.log('3) 英文界面：Nonpartisan 与 Allow a nonpartisan head of state');
  await toggleLanguage(page);
  const enCard = await page.locator('#panel .government-card').innerText();
  assert(enCard.includes('Nonpartisan') && !enCard.includes('无党派人士'), '英文政府卡显示 Nonpartisan，无残留中文');
  await page.locator('.side-tab[data-tab="executive"]').click();
  await page.waitForTimeout(300);
  assert(await page.locator('#f-exec-independent-head').count() === 1 && await page.locator('#f-exec-independent-head').isChecked(), '英文行政机关页签保留已勾选的选项');
  assert((await page.locator('#panel').innerText()).includes('Allow a nonpartisan head of state'), '英文注记/开关标签为 Allow a nonpartisan head of state');
  await page.locator('#f-exec-regime').selectOption('presidential');
  await page.waitForTimeout(700);
  saved = await getSaved(page);
  assert(saved.state.executive.regime === 'presidential', '切回总统制');
  assert(saved.state.executive.allowIndependentHeadOfState === false, '切到总统制会自动关闭无党派元首选项');
  assert(await page.locator('#f-exec-independent-head').count() === 0, '总统制下开关再次隐藏');
  await page.locator('#f-exec-regime').selectOption('parliamentary');
  await page.waitForTimeout(600);
  assert(await page.locator('#f-exec-independent-head').count() === 1 && !(await page.locator('#f-exec-independent-head').isChecked()), '再切回议会制时开关回到未勾选，需玩家重新开启');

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
