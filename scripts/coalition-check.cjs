'use strict';

/*
 * v0.11 党派联盟浏览器测试：检查器查看联盟纲领/席位/绝对多数；
 * 开启“党派联盟协商”后联盟共同纲领法案、党鞭、说明与后续届次结果。
 */
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright-core');

const EDGE = process.env.EDGE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = process.env.CW_URL || 'http://127.0.0.1:4318/dist/index.html';
const OUT = path.resolve(process.env.CW_SHOTS || path.join(__dirname, '..', 'shots'));
const assert = (cond, msg) => { if (!cond) throw new Error('ASSERT: ' + msg); console.log('  ✔ ' + msg); };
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

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(`PAGEERROR ${err.message}`));
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`CONSOLE ${msg.text()}`); });
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForTimeout(800);

  console.log('1) 检查器直接显示党派联盟：成员、潜在共同纲领与各党逐项立场');
  assert(await page.locator('.inspector-coalitions').count() === 1, '默认检查器有党派联盟情报');
  assert(await page.locator('.alliance-detail').count() === 1, '默认河口有一个联盟卡');
  const summary0 = await page.locator('.alliance-detail summary').innerText();
  assert(summary0.includes('联盟 1') && summary0.includes('启明党 + 青岚党'), '联盟卡列出两名成员');
  assert(!summary0.includes('新声党'), '不让与青岚党距离 1.5 的新声党靠桥接进入大帐篷');
  assert(summary0.includes('0 / 41 席') && summary0.includes('距绝对多数还差 21 席'), '尚未选举时显示 0/41 席与门槛 21');
  await page.locator('.alliance-detail summary').click();
  await page.waitForTimeout(150);
  const detail0 = await page.locator('.alliance-detail').innerText();
  assert(detail0.includes('共同纲领（按成员议席加权）'), '展开卡显示共同纲领');
  assert(detail0.includes('各党立场'), '同时列出各党立场');
  assert(detail0.includes('公共支出') && detail0.includes('市场规制') && detail0.includes('地方分权') && detail0.includes('生态保护'), '四个议题都有联盟目标');
  assert(detail0.includes('启明党') && detail0.includes('青岚党') && !detail0.includes('新声党'), '卡上只列联盟两党，不列新声党');

  console.log('2) 默认关闭协商：普通法案不因联盟改票；推演后检查器的席位与多数状态更新');
  await page.locator('.side-tab[data-tab="society"]').click();
  await page.waitForTimeout(300);
  assert(await page.locator('#f-meta-coalition-agenda').count() === 1, '社会设定有党派联盟协商开关');
  assert(!(await page.locator('#f-meta-coalition-agenda').isChecked()), '默认未开启联盟协商');
  await page.locator('#runTermBtn').click();
  await page.waitForTimeout(950);
  let saved = await getSaved(page);
  let report = saved.state.runtime.history[0];
  assert(report.bills.every((b) => !b.coalitionAgreement), '关闭时没有普通联盟协商法案');
  assert(report.laws.length === 7, '关闭时仍是原基线 7 部法律');
  await page.locator('.side-tab[data-tab="inspect"]').click();
  await page.waitForTimeout(350);
  assert(await page.locator('.inspector-coalitions').count() === 1, '推演后检查器仍显示联盟');
  const summary1 = await page.locator('.alliance-detail summary').innerText();
  assert(summary1.includes('25 / 41 席') && summary1.includes('已达绝对多数'), '第1届后显示25/41席与已达绝对多数');
  await page.locator('.alliance-detail summary').click();
  await page.waitForTimeout(150);
  const detail1 = await page.locator('.alliance-detail').innerText();
  assert(detail1.includes('席位：启明党 14') && detail1.includes('青岚党 11') && !detail1.includes('新声党 2'), '展开只列两党席位 14/11，不列新声党 2 席');
  assert(detail1.includes('共同纲领（按成员议席加权）'), '展开可见加权共同纲领');
  assert(detail1.includes('+1.6') && detail1.includes('+1.4'), '共同纲领显示席位加权后的值 1.56/1.44');
  assert(detail1.includes('+2') && detail1.includes('+1'), '各党自身纲领目标也显示');

  console.log('3) 开启联盟协商：重新选举后联盟联合提出共同纲领法案并按党鞭通过');
  await page.locator('.side-tab[data-tab="society"]').click();
  await page.waitForTimeout(300);
  await page.locator('#f-meta-coalition-agenda').check();
  await page.waitForTimeout(450);
  saved = await getSaved(page);
  assert(saved.state.meta.coalitionAgendaEnabled === true && saved.state.runtime.term === 0, '开启协商并重置到第0届');
  assert((await page.locator('#toast').innerText()).includes('已开启党派联盟协商'), '显示开启提示');
  await page.locator('#runTermBtn').click();
  await page.waitForTimeout(950);
  saved = await getSaved(page);
  report = saved.state.runtime.history[0];
  const caBills = report.bills.filter((b) => b.coalitionAgreement);
  assert(caBills.length === 4, '第1届出现 4 宗联盟共同纲领法案');
  assert(caBills.every((b) => b.passed), '4 宗联盟法案全部通过');
  assert(caBills.every((b) => b.coalitionAgreement.coalitionIds.includes('coalition-1')), '都标记 coalition-1 协商');
  assert(caBills.every((b) => b.coalitionAgreement.memberIds.join(',') === 'p_dawn,p_moss'), '协议成员为启明党与青岚党两党');
  const nationalCa = caBills.find((b) => b.councilId === 'c_national');
  assert(nationalCa.issueId === 'i_local' && nationalCa.direction === 1, '国家议会共同纲领法案：地方分权 +1');
  assert(nationalCa.tally.yes === 27 && nationalCa.tally.no === 14, '议案 27 席赞成 / 14 席反对（联盟 25 席）');
  for (const id of ['p_dawn', 'p_moss']) assert(nationalCa.byParty[id] === 'yes', `${id} 在联盟协议中投赞成`);
  assert(nationalCa.byParty.p_voice === 'yes', '新声党虽不在协议内，仍按自身立场投赞成');
  assert(await page.locator('.coalition-agreement-note').count() === 4, '四张法案卡有联盟协商注记');
  const caNote = await page.locator('.coalition-agreement-note').first().innerText();
  assert(caNote.includes('党派联盟协商') && caNote.includes('达成妥协') && caNote.includes('联盟党鞭'), '联盟协商说明中英/含义可见');
  const reportCoalition = report.coalitions[0];
  assert(reportCoalition.seats === 25 && reportCoalition.majorityThreshold === 21 && reportCoalition.isMajority === true, '紧凑联盟 25 席仍达到 21 席绝对多数');
  assert((await page.locator('.coalition-majority.is-majority').count()) >= 1, '观察台联盟卡标出绝对多数');
  await page.locator('.coalition-agreement-note').first().scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(OUT, '61-coalition-agreement.png') });

  console.log('4) 联盟协商后检查器更新，并显示多数状态/共同纲领');
  await page.locator('.side-tab[data-tab="inspect"]').click();
  await page.waitForTimeout(300);
  const summaryAfter = await page.locator('.alliance-detail summary').innerText();
  assert(summaryAfter.includes('25 / 41 席') && summaryAfter.includes('已达绝对多数'), '检查器显示联盟 25/41 席和绝对多数');
  if (!(await page.locator('.alliance-detail').evaluate((el) => el.open))) await page.locator('.alliance-detail summary').click();
  await page.waitForTimeout(120);
  const detailAfter = await page.locator('.alliance-detail').innerText();
  assert(detailAfter.includes('席位：启明党 14') && detailAfter.includes('共同纲领（按成员议席加权）'), '检查器详情含席位和共同纲领');
  assert(detailAfter.includes('市场规制') && detailAfter.includes('生态保护'), '检查器详情列出所有议题');
  await page.locator('.inspector-coalitions').scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(OUT, '60-coalition-inspector.png') });

  console.log('5) 英文检查器与联盟协商注记可读、无残留中文');
  await toggleLanguage(page);
  assert(await page.locator('html').getAttribute('lang') === 'en', '切换到英文');
  const enSummary = await page.locator('.alliance-detail summary').innerText();
  assert(enSummary.includes('Alliance 1') && enSummary.includes('Majority reached'), '英文联盟摘要与多数状态');
  if (!(await page.locator('.alliance-detail').evaluate((el) => el.open))) await page.locator('.alliance-detail summary').click();
  await page.waitForTimeout(120);
  const enDetail = await page.locator('.alliance-detail').innerText();
  assert(enDetail.includes('Common platform (seat-weighted):') && enDetail.includes('Party platforms'), '英文共同纲领与各党平台表头');
  assert(enDetail.includes('Common goal') && enDetail.includes('Issue'), '英文表头');
  let left = await chineseLeftovers(page);
  assert(left.length === 0, '英文检查器（带联盟详情）无残留中文' + (left.length ? ' -> ' + left.slice(0, 6).join(' || ') : ''));
  await page.locator('.inspector-coalitions').scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(OUT, '60-coalition-inspector-en.png') });
  await page.locator('.side-tab[data-tab="observe"]').click();
  await page.waitForTimeout(300);
  assert((await page.locator('.bill-card').first().innerText()).includes('Coalition agreement') || (await page.locator('.coalition-agreement-note').count()) === 4, '英文观察台有 Coaliiton agreement 注记');
  assert((await page.locator('.bill-card').first().innerText()).includes('common platform') || (await page.locator('.coalition-agreement-note').first().innerText()).includes('common platform'), '英文联盟协议说明');
  left = await chineseLeftovers(page);
  assert(left.length === 0, '英文观察台联盟协商报告无残留中文' + (left.length ? ' -> ' + left.slice(0, 6).join(' || ') : ''));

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
