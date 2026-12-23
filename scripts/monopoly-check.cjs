'use strict';

/*
 * v0.10.2 单一政党垄断测试：当唯一有席政党已经实现自己的全部纲领，
 * 但按支持率加权的民意仍指向别的方向时，它仍会提出“民意回应法案”。
 */
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright-core');

const EDGE = process.env.EDGE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = process.env.CW_URL || 'http://127.0.0.1:4318/dist/index.html';
const OUT = path.resolve(process.env.CW_SHOTS || path.join(__dirname, '..', 'shots'));
const assert = (cond, msg) => { if (!cond) throw new Error('ASSERT: ' + msg); console.log('  ✔ ' + msg); };
const getSaved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('constitution-workshop-v1') || 'null'));

function partyCard(page, id) {
  return page.locator('.party-card').filter({ has: page.locator(`input[data-scope="party"][data-field="name"][data-id="${id}"]`) });
}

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

  console.log('1) 查禁另外三个党，只留下启明党；先让它把自己的纲领都实现');
  await page.locator('.side-tab[data-tab="society"]').click();
  await page.waitForTimeout(350);
  for (const id of ['p_stone', 'p_moss', 'p_voice']) {
    await partyCard(page, id).locator('.party-ban-btn').click();
    await page.waitForTimeout(280);
  }
  let saved = await getSaved(page);
  const active = saved.state.parties.filter((p) => p.banned !== true).map((p) => p.id);
  assert(active.length === 1 && active[0] === 'p_dawn', '只剩启明党一个有参选资格的政党');
  assert(saved.state.runtime.term === 0 && saved.state.runtime.history.length === 0, '查禁不重置也不伪造历史（此时尚未推演）');
  for (let i = 0; i < 3; i++) {
    await page.locator('#runTermBtn').click();
    await page.waitForTimeout(950);
  }
  saved = await getSaved(page);
  assert(saved.state.runtime.term === 3 && saved.state.runtime.history.length === 3, '已推演到第 3 届，历史 3 份');
  const report = saved.state.runtime.history[2];
  const publicBills = report.bills.filter((b) => b.publicResponse);
  assert(publicBills.length === 1, '第 3 届出现 1 件民意回应法案（此前两届是普通纲领法案）');
  assert(report.bills.length === 4 && report.agenda === null, '第 3 届既有法案，不再落入零提案诊断');
  const pb = publicBills[0];
  assert(pb.councilId === 'c_national' && pb.sponsorId === 'p_dawn', '由唯一执政党启明党在国家议会提出');
  assert(pb.issueId === 'i_spend' && pb.direction === -1 && pb.directionLabel === '缩减', '党和现状都在 i_spend=2；法案转向民意所在的“缩减”方向');
  assert(typeof pb.publicPreference === 'number' && Math.abs(pb.publicPreference - 0.315) < 1e-9, '记录本议题的加权民意平均位置 0.315');
  assert(pb.byParty.p_dawn === 'yes' && pb.tally.yes === 41 && pb.tally.no === 0, '启明党投赞成，41 席赞成通过');
  assert(pb.passed === true && pb.changes.length === 3 && pb.changes.every((c) => c.from === 2 && c.to === 1), '公共支出在三个选区从 2 降到 1');
  assert(report.bills.filter((b) => !b.publicResponse).every((b) => b.sponsorId === 'p_dawn'), '同一届其他普通法案也来自唯一政党');

  console.log('2) 界面显示“民意回应法案”说明与加权民意，不再是“为什么零提案？”');
  assert(await page.locator('.public-response-note').count() === 1, '法案卡出现民意回应说明');
  const note = await page.locator('.public-response-note').innerText();
  assert(note.includes('民意回应法案') && note.includes('单一政党已实现本党的全部纲领') && note.includes('0.32'), '中文说明：党已实现纲领、民意位置 0.32、仍要求方向');
  assert(note.includes('公共支出') || note.includes('缩减'), '说明中带上本议题的方向');
  assert(await page.locator('.zero-bills-note').count() === 0, '观察台不再显示零提案卡');
  await page.locator('.public-response-note').scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(OUT, '59-monopoly-public-response.png') });

  console.log('3) 英文界面：Public-response Bill 无残留中文');
  await toggleLanguage(page);
  assert(await page.locator('html').getAttribute('lang') === 'en', '切换到英文');
  const enNote = await page.locator('.public-response-note').innerText();
  assert(enNote.includes('Public-response Bill') && enNote.includes('sole party'), '英文民意回应说明');
  const left = await chineseLeftovers(page);
  assert(left.length === 0, '英文垄断议会报告无残留中文' + (left.length ? ' -> ' + left.slice(0, 6).join(' || ') : ''));
  await page.screenshot({ path: path.join(OUT, '59-monopoly-public-response-en.png') });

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
