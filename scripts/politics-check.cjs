'use strict';

/*
 * v0.9 浏览器测试：民意信任度、现实政治开关、议会突发事件、利益交换，
 * 以及这些新 UI 的中英文显示。
 */
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright-core');

const EDGE = process.env.EDGE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = process.env.CW_URL || 'http://127.0.0.1:4318/dist/index.html';
const OUT = path.resolve(process.env.CW_SHOTS || path.join(__dirname, '..', 'shots'));
const assert = (cond, msg) => { if (!cond) throw new Error('ASSERT: ' + msg); console.log('  ✔ ' + msg); };
const getSaved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('constitution-workshop-v1') || 'null'));
const waitForLoad = (page) => page.waitForTimeout(850);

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

async function toggleLanguage(page) {
  await Promise.all([
    page.waitForNavigation({ waitUntil: 'load', timeout: 10000 }),
    page.locator('#langBtn').click()
  ]);
  await waitForLoad(page);
}

async function runTerms(page, n) {
  for (let i = 0; i < n; i++) {
    await page.locator('#runTermBtn').click();
    await page.waitForTimeout(950);
  }
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(`PAGEERROR ${err.message}`));
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`CONSOLE ${msg.text()}`); });
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForTimeout(800);

  console.log('1) 默认：独立于政策契合度的“民意信任度”会因否决与臃肿下降');
  await runTerms(page, 1);
  assert(await page.locator('.trust-card').count() === 1, '报告出现“民意信任度”卡');
  const trustText = await page.locator('.trust-card').innerText();
  assert(trustText.includes('民意信任度') && trustText.includes('对议会办事的评价'), '信任卡说明它是对办事过程的评价');
  assert((await page.locator('.trust-score').innerText()) === '56.6', '河口第 1 届信任为 56.6');
  assert((await page.locator('.trust-move').innerText()) === '60 → 56.6', '显示起始 60 → 56.6');
  assert(trustText.includes('通过法案') && trustText.includes('+2.8'), '通过 7 件法案 +2.8');
  assert(trustText.includes('否决法案') && trustText.includes('−4.8'), '否决 6 件 −4.8');
  assert(trustText.includes('制度臃肿') && trustText.includes('−1.4'), '臃肿 34.9% −1.4');
  await page.locator('.trust-details summary').click();
  await page.waitForTimeout(180);
  const trustDetail = await page.locator('.trust-detail-body').innerText();
  assert(trustDetail.includes('初始 60 分') && trustDetail.includes('每通过 1 件法案 +0.4'), '展开说明信任的初值与权重');
  assert(trustDetail.includes('不是政策契合度，也不是政党支持率'), '明确区分信任、政策契合度与政党支持');
  let saved = await getSaved(page);
  assert(saved.state.meta.politicsEnabled === false, '默认关闭现实政治（保留经典基准行为）');
  assert(saved.state.runtime.history[0].trust.after === 56.6 && saved.state.runtime.trust === 56.6, '信任值写入报告并累计进 runtime');
  await page.screenshot({ path: path.join(OUT, '50-public-trust.png') });

  console.log('2) 社会设定开启“现实政治”：第 2 届出现利益交换；两案同时通过');
  await page.locator('.side-tab[data-tab="society"]').click();
  await page.waitForTimeout(350);
  assert(await page.locator('#f-meta-politics').count() === 1, '社会设定有现实政治开关');
  assert(!(await page.locator('#f-meta-politics').isChecked()), '默认未勾选');
  await page.evaluate(() => document.querySelector('#f-meta-politics').scrollIntoView({ block: 'center' }));
  await page.locator('#f-meta-politics').check();
  await page.waitForTimeout(450);
  saved = await getSaved(page);
  assert(saved.state.meta.politicsEnabled === true && saved.state.runtime.term === 0, '开启现实政治并重置到第 0 届');
  assert((await page.locator('#toast').innerText()).includes('已开启现实政治'), '给出开启后的提示');
  await page.screenshot({ path: path.join(OUT, '51-politics-toggle.png') });
  await runTerms(page, 1);
  assert(await page.locator('.shock-card').count() === 0, '第 1 届不触发突发事件');
  saved = await getSaved(page);
  assert(saved.state.runtime.history[0].shock === null && saved.state.runtime.history[0].deals.length === 0, '第 1 届没有 shock/deal');
  await runTerms(page, 1);
  assert(await page.locator('.bill-politics.deal-effect').count() === 2, '第 2 届出现两张利益交换法案的标注');
  const dealNotes = await page.locator('.bill-politics.deal-effect').allInnerTexts();
  assert(dealNotes.some((t) => t.includes('利益交换') && t.includes('青岚党')), '启明党法案标注：青岚党改投赞成');
  assert(dealNotes.some((t) => t.includes('利益交换') && t.includes('启明党')), '青岚党法案标注：启明党改投赞成');
  assert(dealNotes[0].includes('《市场规制（收紧）法案》') || dealNotes[0].includes('《公共支出（扩大）法案》'), '标注写明交换对方的法案');
  saved = await getSaved(page);
  const dealReport = saved.state.runtime.history[1];
  assert(dealReport.deals.length === 1, '报告记录一笔（去重后的）成交');
  assert(dealReport.deals[0].councilId === 'c_national' && dealReport.deals[0].partnerPartyId === 'p_moss', '成交在河口国民议会：启明党↔青岚党');
  const dealBills = dealReport.bills.filter((b) => b.deal);
  assert(dealBills.length === 2 && dealBills.every((b) => b.passed), '交换的两案都通过');
  assert((await page.locator('.trust-score').innerText()) === '50.8', '利益交换带来更多成法，但仍因否决与臃肿，信任降到 50.8');
  await page.screenshot({ path: path.join(OUT, '52-vote-trade.png') });

  console.log('3) 英文界面：利益交换说明与信任卡均可读，且无残留中文');
  await toggleLanguage(page);
  assert(await page.locator('html').getAttribute('lang') === 'en', '切换后英文');
  assert((await page.locator('.bill-politics.deal-effect').first().innerText()).includes('Vote trade'), '利益交换说明为 Vote trade');
  const enTrust = await page.locator('.trust-card').innerText();
  assert(enTrust.includes('PUBLIC TRUST') && enTrust.includes('Bills rejected'), '英文信任卡与细项');
  const term2Leftover = await chineseLeftovers(page);
  assert(term2Leftover.length === 0, '英文第 2 届（含交换、事件、标题）无残留中文' + (term2Leftover.length ? ' -> ' + JSON.stringify(term2Leftover) : ''));
  await page.screenshot({ path: path.join(OUT, '52-vote-trade-en.png') });
  await toggleLanguage(page);
  assert(await page.locator('html').getAttribute('lang') === 'zh-CN', '切回中文');

  console.log('4) 青川：第 2 届出现突发事件卡，第 3 届改变一个党团的投票');
  await page.locator('[data-template="qingchuan"]').click();
  await page.waitForTimeout(450);
  await page.locator('.side-tab[data-tab="society"]').click();
  await page.waitForTimeout(350);
  await page.locator('#f-meta-politics').check();
  await page.waitForTimeout(450);
  await runTerms(page, 3);
  assert(await page.locator('.shock-card').count() === 1, '第 3 届报告有“议会突发事件”卡');
  const shockText = await page.locator('.shock-card').innerText();
  assert(shockText.includes('议会突发事件') && shockText.includes('生态灾害'), '突发事件为生态灾害');
  assert(shockText.includes('焦点 · 生态保护 · 保护'), '写明议题和事件方向');
  assert(shockText.includes('+1.03'), '显示本届投票偏移幅度 +1.03');
  assert(shockText.includes('改变了投票'), '显示有党团因事件改变投票');
  assert(await page.locator('.bill-politics.shock-effect').count() === 1, '相关法案卡上标注突发事件效应');
  saved = await getSaved(page);
  const shockReport = saved.state.runtime.history[2];
  assert(shockReport.shock.templateId === 'ecological_disaster' && shockReport.shock.boost === 1.03, 'report.shock 记录模板与幅度');
  const switchedBill = shockReport.bills.find((b) => b.shock && b.shock.switched.includes('p_voice'));
  assert(!!switchedBill, '新声党因突发事件在相关法案上改变投票');
  await page.screenshot({ path: path.join(OUT, '53-parliament-shock.png') });

  console.log('5) 英文突发事件与信任卡：无残留中文');
  await toggleLanguage(page);
  assert(await page.locator('html').getAttribute('lang') === 'en', '突发事件报告切为英文');
  const enShock = await page.locator('.shock-card').innerText();
  assert(enShock.includes('PARLIAMENTARY SHOCK') && enShock.includes('Ecological disaster'), '英文突发事件卡');
  assert((await page.locator('.bill-politics.shock-effect').first().innerText()).includes('Shock effect'), '英文法案标注 Shock effect');
  assert(enShock.includes('changed votes on 1 Bill') || enShock.includes('The shock changed votes'), '英文说明改变了哪些法案的票数');
  const left = await chineseLeftovers(page);
  assert(left.length === 0, '英文第 3 届（含突发事件、后续组合事件、法案标题）无残留中文' + (left.length ? ' -> ' + left.slice(0, 5).join(' || ') : ''));
  await page.screenshot({ path: path.join(OUT, '53-parliament-shock-en.png') });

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
