'use strict';

/*
 * v0.11.1 长期立法僵局的信任惩罚浏览器测试：
 * 连续0宗法案通过时，第2届额外扣40%，第3届起额外扣55%；有法案通过则连续计数清零。
 */
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright-core');

const EDGE = process.env.EDGE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = process.env.CW_URL || 'http://127.0.0.1:4318/dist/index.html';
const OUT = path.resolve(process.env.CW_SHOTS || path.join(__dirname, '..', 'shots'));
const assert = (cond, msg) => { if (!cond) throw new Error('ASSERT: ' + msg); console.log('  ✔ ' + msg); };
const getSaved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('constitution-workshop-v1') || 'null'));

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
  await page.waitForTimeout(850);
}

async function installNeutralQingchuan(page) {
  await page.evaluate(() => {
    const s = window.PolityPresets.qingchuan();
    for (const party of s.parties) for (const issue of s.issues) party.pos[issue.id] = 0;
    s.meta.title = '青川市';
    window.PolitySim.initRuntime(s);
    localStorage.setItem('constitution-workshop-v1', JSON.stringify({
      v: 1, templateId: null, tab: 'observe', observeTerm: null, state: s
    }));
  });
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(800);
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
  await page.waitForTimeout(700);
  await installNeutralQingchuan(page);

  console.log('1) 第1届零通过：记录连续1届，尚未额外扣百分比');
  await runOne(page);
  let saved = await getSaved(page);
  let report = saved.state.runtime.history[0];
  assert(report.bills.length === 0 && report.trust.passed === 0, '第1届零提案、零通过');
  assert(report.trust.deadlockStreak === 1 && report.trust.deadlockPct === 0 && report.trust.deadlockPenalty === 0, '第1个零通过届不额外扣');
  assert(report.trust.after === 60, '第1届信任仍为60');
  const note = await page.locator('.zero-bills-note').innerText();
  assert(note.includes('连续两届没有任何法案通过后') && note.includes('第3届起额外扣55%'), '零提案说明卡提示长期僵局的百分比惩罚');
  assert((await page.locator('.trust-term').filter({ hasText: '立法僵局' }).count()) === 0, '尚未触发时信任卡没有僵局分项');

  console.log('2) 第2届连续零通过：额外扣当时信任的40%（60→36）');
  await runOne(page);
  saved = await getSaved(page);
  report = saved.state.runtime.history[1];
  assert(report.trust.deadlockStreak === 2 && report.trust.deadlockPct === 40, '连续2届零通过 → 40%');
  assert(report.trust.deadlockPenalty === -24 && report.trust.delta === -24 && report.trust.after === 36, '额外扣24，信任60→36');
  assert(saved.state.runtime.deadlockStreak === 2 && saved.state.runtime.trust === 36, '连续计数与信任写入 runtime');
  assert((await page.locator('.trust-score').innerText()) === '36', '信任卡分数显示36');
  let deadlockTerm = page.locator('.trust-term').filter({ hasText: '立法僵局' });
  assert(await deadlockTerm.count() === 1, '信任卡出现“立法僵局”分项');
  const deadText2 = await deadlockTerm.innerText();
  assert(deadText2.includes('连续2届零通过') && deadText2.includes('−40%') && deadText2.includes('−24'), '僵局分项显示连续2届、−40%、−24');
  assert((await page.locator('.trust-card').innerText()).includes('60 → 36'), '信任卡显示 60 → 36');
  await page.screenshot({ path: path.join(OUT, '62-trust-deadlock-2.png') });

  console.log('3) 第3届连续零通过：额外扣55%（36→16.2，累计下降73%）');
  await runOne(page);
  saved = await getSaved(page);
  report = saved.state.runtime.history[2];
  assert(report.trust.deadlockStreak === 3 && report.trust.deadlockPct === 55, '连续3届零通过 → 55%');
  assert(report.trust.deadlockPenalty === -19.8 && report.trust.before === 36 && report.trust.after === 16.2, '额外扣19.8，信任36→16.2');
  assert((60 - report.trust.after) / 60 > 0.5, '累计从60降到16.2，已超过半数民意信任');
  assert((await page.locator('.trust-score').innerText()) === '16.2', '信任卡分数显示16.2');
  deadlockTerm = page.locator('.trust-term').filter({ hasText: '立法僵局' });
  const deadText3 = await deadlockTerm.innerText();
  assert(deadText3.includes('连续3届零通过') && deadText3.includes('−55%') && deadText3.includes('−19.8'), '第3届分项显示−55%与−19.8');
  assert((await page.locator('.trust-card').innerText()).includes('36 → 16.2'), '信任卡显示 36 → 16.2');
  await page.screenshot({ path: path.join(OUT, '62-trust-deadlock.png') });

  console.log('4) 英文信任卡/零提案说明同步，无残留中文');
  await toggleLanguage(page);
  assert(await page.locator('html').getAttribute('lang') === 'en', '切换英文');
  const enTrust = await page.locator('.trust-card').innerText();
  assert(enTrust.includes('Legislative deadlock') && enTrust.includes('3 zero-pass terms') && enTrust.includes('−55%'), '英文僵局分项');
  await page.locator('.trust-details summary').click();
  await page.waitForTimeout(120);
  const enTrustDetail = await page.locator('.trust-detail-body').innerText();
  assert(enTrustDetail.includes('After 2 consecutive terms with no Bill passed') && enTrustDetail.includes('One passed Bill resets the streak'), '英文信任说明包含百分比规则');
  assert((await page.locator('.zero-bills-note').innerText()).includes('After two consecutive terms without a single Bill passed'), '英文零提案卡同步提示');
  const left = await chineseLeftovers(page);
  assert(left.length === 0, '英文僵局报告无残留中文' + (left.length ? ' -> ' + left.slice(0, 5).join(' || ') : ''));
  await page.screenshot({ path: path.join(OUT, '62-trust-deadlock-en.png') });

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
