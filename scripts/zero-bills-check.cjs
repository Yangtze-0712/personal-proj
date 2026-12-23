'use strict';

/*
 * 零提案诊断浏览器测试：
 *  1. 所有有席党团都站在现状（立场全为 0 的最小结构）：仍会照常发生事件，
 *     但不会有人提案；报告应明确解释“稳定均衡”，效率卡显示“暂无议程”。
 *  2. 门槛 100% 导致无议员：应归因“没有选出任何议员”，而不是“党团已满意”。
 *  3. 英文界面同样显示这些解释。
 * 需先启动 scripts/serve.mjs。用法：node scripts/zero-bills-check.cjs
 */
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright-core');

const EDGE = process.env.EDGE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = process.env.CW_URL || 'http://127.0.0.1:4318/dist/index.html';
const OUT = path.resolve(process.env.CW_SHOTS || path.join(__dirname, '..', 'shots'));
const assert = (cond, msg) => { if (!cond) throw new Error('ASSERT: ' + msg); console.log('  ✔ ' + msg); };
const getSaved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('constitution-workshop-v1') || 'null'));

async function installState(page, kind, title) {
  await page.evaluate(({ kind, title }) => {
    let s;
    if (kind === 'neutral') {
      // 使用内置预设的名称，便于同时验证英文词条；唯一改动是四党立场都设成 0，
      // 也就是所有有席党团都已经站在现状刻度上。
      s = window.PolityPresets.qingchuan();
      for (const party of s.parties) for (const issue of s.issues) party.pos[issue.id] = 0;
    } else {
      s = window.PolityPresets.qingchuan();
      s.councils[0].thresholdPct = 100;
    }
    s.meta.title = title;
    window.PolitySim.initRuntime(s);
    localStorage.setItem('constitution-workshop-v1', JSON.stringify({
      v: 1, templateId: null, tab: 'inspect', observeTerm: null, state: s
    }));
  }, { kind, title });
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(750);
  await page.locator('#runTermBtn').click();
  await page.waitForTimeout(850);
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const errors = [];
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.on('pageerror', (err) => errors.push(`PAGEERROR ${err.message}`));
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`CONSOLE ${msg.text()}`); });
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForTimeout(750);

  console.log('1) 全部有席党团立场与现状一致：0 提案，但事件照常，报告解释是稳定均衡');
  await installState(page, 'neutral', '零提案实验');
  assert((await page.locator('.report-title').innerText()).includes('第 1 届推演报告'), '已经成功推进到第 1 届');
  assert(await page.locator('.zero-bills-note').count() === 1, '观察台出现“为什么零提案？”说明卡');
  const note = await page.locator('.zero-bills-note').innerText();
  assert(note.includes('为什么零提案？'), '说明卡有明确标题');
  assert(note.includes('全部有席党团都已站在当前政策刻度上'), '说明指出全部有席党团的立场等于现状');
  assert(note.includes('零提案就是稳定均衡') && note.includes('不代表时间流动卡死'), '解释这是稳定均衡而不是时间停了');
  assert(note.includes('事件仍在改变支持率'), '说明事件仍会改变支持率，可能下次选举打破均衡');
  assert(note.includes('若想现在就看到议案'), '给出可操作的打破均衡建议');
  assert((await page.locator('.efficiency-level').innerText()).includes('暂无议程'), '效率卡等级为“暂无议程”');
  assert((await page.locator('.efficiency-score').innerText()) === '—', '无提案时效率分显示 — 而不是 0');
  assert((await page.locator('.bill-list .bill-card').count()) === 0, '本届没有任何法案卡');
  let saved = await getSaved(page);
  let report = saved.state.runtime.history[0];
  assert(report.bills.length === 0, '报告 bills 为 0');
  assert(report.events.length >= 1, '同届的选区随机事件仍然正常发生');
  assert(await page.locator('.event-list .event-card').count() >= 1, '事件卡照常显示');
  assert(report.agenda.summary.satisfied === 1, 'agenda.summary.satisfied = 1');
  assert(report.agenda.authorities[0].reason === 'satisfied', '归因是 satisfied（党团已实现立场）');
  assert(report.agenda.authorities[0].seatedParties === 4, '四党都取得席位（3/2/2/2）');
  assert(report.agenda.authorities[0].satisfiedPairs === 16 && report.agenda.authorities[0].possiblePairs === 0, '4 个有席党团 × 4 个议题都无方向可拨，也没有可提交的提案');
  assert(report.efficiency.score === null, '报告效率分不变为 0，而是 null');
  await page.screenshot({ path: path.join(OUT, '47-zero-bills-note.png') });

  console.log('2) 门槛 100% 令所有人落选：归因“没有选出任何议员”，不是“已满意”');
  await installState(page, 'no-seats', '无议员实验');
  assert((await page.locator('.zero-bills-note').count()) === 1, '无议员时也显示零提案说明');
  const noSeatNote = await page.locator('.zero-bills-note').innerText();
  assert(noSeatNote.includes('没有选出任何议员'), '明确写出没有选出任何议员');
  assert(!noSeatNote.includes('全部有席党团都已站在当前政策刻度上'), '不会误归因为党团满意现状');
  saved = await getSaved(page);
  report = saved.state.runtime.history[0];
  assert(report.events.length >= 1, '无议员时选区事件仍照常发生');
  assert(report.agenda.summary.noSeats === 1, 'agenda.summary.noSeats = 1');
  assert(report.agenda.authorities[0].reason === 'no_seats', '归因是 no_seats');
  assert(report.agenda.authorities[0].seatedParties === 0 && report.agenda.authorities[0].lowerFilledSeats === 0, '确实没有任何议员');
  await page.screenshot({ path: path.join(OUT, '48-zero-bills-no-seats.png') });

  console.log('3) 英文界面：同样说明为什么零提案，无残留中文');
  await page.goto(`${BASE}?lang=en`, { waitUntil: 'load' });
  await page.waitForTimeout(800);
  await installState(page, 'neutral', '青川市');
  assert(await page.locator('html').getAttribute('lang') === 'en', '当前是英文界面');
  const enNote = await page.locator('.zero-bills-note').innerText();
  assert(enNote.toLowerCase().includes('why zero bills?'), '英文标题为 Why zero bills?');
  assert(enNote.includes('every seated party already sits at the current policy scale'), '英文说明解释有席党团与现状一致');
  assert(enNote.includes('zero Bills is a stable equilibrium'), '英文说明为稳定均衡');
  assert(enNote.includes('To see Bills now'), '英文说明给出可操作建议');
  assert((await page.locator('.efficiency-level').innerText()).includes('No agenda'), '英文效率卡等级 No agenda');
  const left = await page.evaluate(() => {
    const out = [];
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        const el = n.parentElement;
        if (!el || ['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(el.tagName) || el.closest('[data-i18n-skip]')) return 2;
        return /[\u4e00-\u9fff]/.test(n.nodeValue || '') ? 1 : 2;
      }
    });
    while (w.nextNode()) { const t = w.currentNode.nodeValue.replace(/\s+/g, ' ').trim(); if (t) out.push(t); }
    return out;
  });
  assert(left.length === 0, '英文零提案页面无残留中文' + (left.length ? ' -> ' + left.slice(0, 4).join(' || ') : ''));
  await page.screenshot({ path: path.join(OUT, '49-zero-bills-english.png') });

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
