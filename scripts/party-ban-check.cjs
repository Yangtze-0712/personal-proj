'use strict';

/*
 * v0.9.1 浏览器测试：查禁/解封党派（保留支持率但不得参选/取得席位/提案/投票）、
 * 英文状态文案、以及「添加政党」上限从 6 提高到 12（12 个不同颜色）。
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

  await page.locator('#runTermBtn').click();
  await page.waitForTimeout(950);
  let saved = await getSaved(page);
  assert(saved.state.runtime.term === 1 && saved.state.runtime.history.length === 1, '先推演 1 届，得到可保留的历史');
  assert(saved.state.runtime.history[0].elections.c_national.partySeats.p_dawn > 0, '第 1 届启明党仍取得国家议席');

  console.log('1) 社会设定有查禁按钮；查禁启明党不重置推演、不改变支持率，下一届起生效');
  await page.locator('.side-tab[data-tab="society"]').click();
  await page.waitForTimeout(350);
  assert(await page.locator('.party-ban-btn').count() === 4, '四个政党卡都有查禁按钮');
  let before = await getSaved(page);
  const supportBefore = before.state.districts.map((d) => d.support.p_dawn);
  const card = partyCard(page, 'p_dawn');
  assert((await card.locator('.party-ban-btn').innerText()) === '查禁', '启明党初始为“查禁”');
  await card.locator('.party-ban-btn').click();
  await page.waitForTimeout(500);
  saved = await getSaved(page);
  assert(saved.state.parties.find((p) => p.id === 'p_dawn').banned === true, 'party.banned = true');
  assert(saved.state.runtime.term === 1 && saved.state.runtime.history.length === 1, '查禁不重置推演：仍是第 1 届，历史仍有 1 份');
  assert(saved.state.runtime.history[0].elections.c_national.partySeats.p_dawn > 0, '已结束的第 1 届历史保留查禁前的议席');
  assert(JSON.stringify(saved.state.districts.map((d) => d.support.p_dawn)) === JSON.stringify(supportBefore), '查禁本身不改变任何选区的支持率');
  assert(await page.locator('.party-card.is-banned').count() === 1, '被查禁的党卡有 is-banned 标记');
  assert((await page.locator('.party-card.is-banned .party-status').innerText()).includes('已查禁 · 不参选，支持率保留'), '状态明确：不参选、支持率保留');
  assert((await page.locator('.party-card.is-banned .party-ban-btn').innerText()) === '解封', '按钮变成“解封”');
  const banToast = await page.locator('#toast').innerText();
  assert(banToast.includes('从下一届选举起不能参选或进入议会') && banToast.includes('已结束的届次保留'), '提示：下一届起生效，历史保留');

  console.log('2) 再推演一届：四院都没有被查禁党的席位和选票；其他人填满席位；支持率仍 > 0');
  await page.locator('#runTermBtn').click();
  await page.waitForTimeout(950);
  assert(await page.locator('.banned-note').count() === 4, '四张选举卡都有“被查禁、未参选”附注');
  assert((await page.locator('.banned-note').first().innerText()).includes('被查禁、未参选：启明党'), '附注写出被查禁党名');
  saved = await getSaved(page);
  const report = saved.state.runtime.history[1];
  const ids = ['c_national', 'c_north', 'c_hill', 'c_bay'];
  for (const id of ids) {
    const e = report.elections[id];
    assert(e.partySeats.p_dawn === 0 && e.partyVotes.p_dawn === 0, `${id}：启明党 0 席、0 计票`);
    assert(e.bannedParties.includes('p_dawn') && !e.qualified.includes('p_dawn') && !e.excluded.includes('p_dawn'), `${id}：进入 bannedParties，不算门槛排除`);
    assert(e.filledSeats === e.totalSeats, `${id}：其余政党填满全部席位`);
  }
  assert(report.bills.every((b) => b.sponsorId !== 'p_dawn'), '没有启明党提案');
  assert(report.bills.every((b) => !b.byParty || !Object.prototype.hasOwnProperty.call(b.byParty, 'p_dawn')), '启明党不出现在任何投票名单');
  assert(saved.state.districts.every((d) => d.support.p_dawn > 0), '被查禁党在各选区仍保留一定支持率');
  assert(saved.state.districts.every((d) => Math.abs(Object.values(d.support).reduce((a, b) => a + b, 0) - 100) < 0.05), '支持率仍归一');
  assert(saved.state.runtime.term === 2 && saved.state.runtime.history.length === 2, '禁令从第 2 届开始生效，历史累积为 2 份');
  await page.locator('.election-card').first().scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(OUT, '54-banned-party.png') });

  console.log('3) 英文界面也说明查禁与保留支持率');
  await toggleLanguage(page);
  assert(await page.locator('html').getAttribute('lang') === 'en', '切到英文');
  assert((await page.locator('.banned-note').first().innerText()).includes('Banned, not on the ballot: Dawn Party'), '英文选举卡说明 Banned, not on the ballot');
  const enLeft = await chineseLeftovers(page);
  assert(enLeft.length === 0, '英文查禁后报告无残留中文' + (enLeft.length ? ' -> ' + enLeft.slice(0, 6).join(' || ') : ''));
  await page.locator('.side-tab[data-tab="society"]').click();
  await page.waitForTimeout(300);
  assert((await page.locator('.party-card.is-banned .party-status').innerText()).includes('Banned · cannot run; support retained'), '英文状态显示 Banned / support retained');
  assert((await page.locator('.party-card.is-banned .party-ban-btn').innerText()) === 'Unban', '英文按钮为 Unban');
  await toggleLanguage(page);
  assert(await page.locator('html').getAttribute('lang') === 'zh-CN', '切回中文');

  console.log('4) 解封不重置历史；下一届选举启明党可以再次取得席位，报告不再出现被查禁说明');
  await page.locator('.party-card.is-banned .party-ban-btn').click();
  await page.waitForTimeout(500);
  saved = await getSaved(page);
  assert(saved.state.parties.find((p) => p.id === 'p_dawn').banned === false, '解封：party.banned = false');
  assert(saved.state.runtime.term === 2 && saved.state.runtime.history.length === 2, '解封不重置推演：仍停留在第 2 届、历史仍 2 份');
  assert((await page.locator('#toast').innerText()).includes('从下一届选举起可重新参选'), '提示解封从下一届起生效');
  assert((await page.locator('.party-card.is-banned').count()) === 0, '卡片不再有 banned 标记');
  assert((await card.locator('.party-status').innerText()).includes('可参选'), '状态恢复“可参选”');
  await page.locator('#runTermBtn').click();
  await page.waitForTimeout(950);
  saved = await getSaved(page);
  assert(saved.state.runtime.term === 3 && saved.state.runtime.history.length === 3, '解封后的下一届是第 3 届，历史累积为 3 份');
  const afterReport = saved.state.runtime.history[2];
  assert(afterReport.elections.c_national.partySeats.p_dawn > 0, '解封后可再次取得国民议会议席');
  assert(afterReport.elections.c_national.qualified.includes('p_dawn'), '启明党重新进入合格名单');
  assert(await page.locator('.banned-note').count() === 0, '报告不再有被查禁附注');
  assert(afterReport.bills.some((b) => b.sponsorId === 'p_dawn' || Object.prototype.hasOwnProperty.call(b.byParty || {}, 'p_dawn')), '启明党重新参与立法');
  await page.screenshot({ path: path.join(OUT, '55-unbanned-party.png') });

  console.log('5) 新上下文：最多 12 个政党，新增政党有 12 种不同颜色');
  const context2 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page2 = await context2.newPage();
  page2.on('pageerror', (err) => errors.push(`PAGEERROR(cap) ${err.message}`));
  page2.on('console', (msg) => { if (msg.type() === 'error') errors.push(`CONSOLE(cap) ${msg.text()}`); });
  await page2.goto(BASE, { waitUntil: 'load' });
  await page2.waitForTimeout(800);
  await page2.locator('.side-tab[data-tab="society"]').click();
  await page2.waitForTimeout(300);
  const addBtn = page2.locator('[data-action="add-party"]');
  for (let i = 0; i < 8; i++) {
    await addBtn.click();
    await page2.waitForTimeout(130);
  }
  let capSaved = await getSaved(page2);
  assert(capSaved.state.parties.length === 12, '从 4 个政党连续添加 8 个，达到 12 个');
  assert(await page2.locator('.party-card').count() === 12, '社会设定渲染 12 张政党卡');
  assert(new Set(capSaved.state.parties.map((p) => String(p.color).toLowerCase())).size === 12, '12 个政党有 12 种不同颜色');
  await addBtn.click();
  await page2.waitForTimeout(250);
  capSaved = await getSaved(page2);
  assert(capSaved.state.parties.length === 12, '第 13 个被拒绝，仍是 12 个');
  assert((await page2.locator('#toast').innerText()).includes('最多容纳 12 个政党'), '提示最多容纳 12 个政党');

  if (errors.length) {
    console.error('\n浏览器错误：');
    errors.forEach((e) => console.error(e));
    process.exitCode = 1;
  } else {
    console.log('\n浏览器控制台没有错误。');
  }
  await context2.close();
  await context.close();
  await browser.close();
}

main().catch((err) => { console.error(err); process.exit(1); });
