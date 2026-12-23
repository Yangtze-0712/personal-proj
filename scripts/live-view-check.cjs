'use strict';

/*
 * 观察台稳定性测试：时间流动换届时不再重绘整个界面，打开的计票明细、滚动位置和
 * 当前标签页保持；正看最新一届时跟随更新，回看旧届时新报告只进入提示按钮。
 * 需先启动 scripts/serve.mjs。用法：node scripts/live-view-check.cjs
 */
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright-core');

const EDGE = process.env.EDGE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = process.env.CW_URL || 'http://127.0.0.1:4318/dist/index.html';
const OUT = path.resolve(process.env.CW_SHOTS || path.join(__dirname, '..', 'shots'));
const assert = (cond, msg) => { if (!cond) throw new Error('ASSERT: ' + msg); console.log('  ✔ ' + msg); };
const getSaved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('constitution-workshop-v1') || 'null'));
const termNumber = async (page) => {
  const match = (await page.locator('#statusTerm').innerText()).match(/\d+/);
  return match ? Number(match[0]) : 0;
};
const waitTermAtLeast = (page, n) => page.waitForFunction((want) => {
  const m = (document.querySelector('#statusTerm').textContent.match(/\d+/) || [0])[0];
  return Number(m) >= want;
}, n, { timeout: 9000 });

async function pauseFlow(page) {
  if (await page.locator('#timeDock').getAttribute('data-state') === 'flowing') {
    await page.locator('#timeFlowBtn').click();
    await page.waitForTimeout(250);
  }
  assert(await page.locator('#timeDock').getAttribute('data-state') === 'paused', '时间已暂停');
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
  await page.waitForTimeout(900);

  console.log('1) 打开计票明细并滚动；时间流动到下一届时视图不被重置');
  await page.locator('#runTermBtn').click();
  await page.waitForTimeout(700);
  assert((await page.locator('.side-tab.active').innerText()).includes('观察台'), '单步推演后停在观察台');
  const firstDetails = page.locator('.election-details').first();
  await firstDetails.locator('summary').click();
  await page.waitForTimeout(250);
  const openedKey = await firstDetails.getAttribute('data-detail-key');
  assert(openedKey && await firstDetails.evaluate((el) => el.open), '打开一张选举卡的“查看计票明细”');
  await page.evaluate(() => { document.querySelector('#panelScroll').scrollTop = 420; });
  await page.waitForTimeout(150);
  const beforeScroll = await page.locator('#panelScroll').evaluate((el) => el.scrollTop);
  assert(beforeScroll > 200, `报告面板已经滚动到下方（scrollTop=${Math.round(beforeScroll)}）`);
  const beforeTerm = await termNumber(page);
  await page.locator('#timeFlowBtn').click();
  await waitTermAtLeast(page, beforeTerm + 1);
  await page.waitForFunction((t) => (document.querySelector('.report-title')?.textContent || '').includes(`第 ${t} 届`), beforeTerm + 1, { timeout: 2500 });
  await pauseFlow(page);
  assert(await page.locator('.side-tab.active').innerText().then((t) => t.includes('观察台')), '时间换届后仍在观察台');
  assert((await page.locator('.report-title').innerText()).includes(`第 ${beforeTerm + 1} 届`), '正看最新一届时自动跟随到新一届报告');
  assert(await page.locator('#panelScroll').evaluate((el) => el.scrollTop) === beforeScroll, '换届后滚动位置保持');
  const detailAfter = page.locator(`.election-details[data-detail-key="${openedKey}"]`);
  assert(await detailAfter.count() === 1 && await detailAfter.evaluate((el) => el.open), '换届后原先打开的计票明细仍然打开');
  assert(await detailAfter.innerText().then((t) => t.includes('计票明细') || t.includes('胜出') || t.includes('得票') || t.includes('选举人') || t.includes('席位')), '计票明细内容是新的选举数据且仍可读');
  const seatDeltas = page.locator('.seat-delta');
  assert(await seatDeltas.count() > 0, '新一届选举卡显示相对上届的席位增减标记');
  const deltaTexts = await seatDeltas.allInnerTexts();
  assert(deltaTexts.every((t) => /[▲▼]/.test(t)), '席位变化用 ▲ / ▼ 标出');
  await page.screenshot({ path: path.join(OUT, '38-live-seat-detail.png') });

  console.log('2) 回看旧届时：自动换届不抢走视图，只在新报告按钮里提示');
  await page.locator('[data-action="term-prev"]').click();
  await page.waitForTimeout(350);
  assert((await page.locator('.report-title').innerText()).includes(`第 ${beforeTerm} 届`), '翻回上一届报告');
  const oldDetails = page.locator('.election-details').first();
  await oldDetails.locator('summary').click();
  await page.waitForTimeout(200);
  const oldOpenKey = await oldDetails.getAttribute('data-detail-key');
  await page.evaluate(() => { document.querySelector('#panelScroll').scrollTop = 380; });
  await page.waitForTimeout(150);
  const oldScroll = await page.locator('#panelScroll').evaluate((el) => el.scrollTop);
  await page.locator('#timeFlowBtn').click();
  await waitTermAtLeast(page, beforeTerm + 2);
  await page.waitForTimeout(250);
  await pauseFlow(page);
  assert((await page.locator('.report-title').innerText()).includes(`第 ${beforeTerm} 届`), '回看旧届时，时间换届没有把报告切走');
  const oldDetailAfter = page.locator(`.election-details[data-detail-key="${oldOpenKey}"]`);
  assert(await oldDetailAfter.evaluate((el) => el.open), '旧届报告的计票明细仍保持打开');
  assert(await page.locator('#panelScroll').evaluate((el) => el.scrollTop) === oldScroll, '旧届报告的滚动位置保持');
  assert(await page.locator('#timeNewReport').isVisible(), '已有新一届报告时出现提示按钮');
  assert((await page.locator('#timeNewReport').textContent()).replace(/\s+/g, ' ').includes(`第 ${beforeTerm + 2} 届`), '提示按钮写明最新的届次');
  await page.screenshot({ path: path.join(OUT, '39-new-report-ready.png') });
  await page.locator('#timeNewReport').click();
  await page.waitForTimeout(350);
  assert((await page.locator('.report-title').innerText()).includes(`第 ${beforeTerm + 2} 届`), '点提示按钮才跳到最新报告');
  assert(await page.locator('#timeNewReport').isHidden(), '查看最新后提示按钮消失');
  const latestSaved = await getSaved(page);
  assert(latestSaved.observeTerm === beforeTerm + 2, '已查看的届次写入存档');

  console.log('3) 在检查器里查看选区时，时间换届实时刷新检查器，并保持跟随最新');
  await page.locator('.side-tab[data-tab="inspect"]').click();
  await page.waitForTimeout(250);
  const districtNode = page.locator('.node.district').first();
  await districtNode.click({ position: { x: 36, y: 28 } });
  await page.waitForTimeout(300);
  const districtName = await page.locator('#f-district-name').inputValue();
  const inspectorDetails = page.locator('.inspector-details').first();
  await inspectorDetails.locator('summary').click();
  await page.waitForTimeout(200);
  await page.evaluate(() => { document.querySelector('#panelScroll').scrollTop = 240; });
  await page.waitForTimeout(150);
  const inspectorScroll = await page.locator('#panelScroll').evaluate((el) => el.scrollTop);
  const tBefore = await termNumber(page);
  await page.locator('#timeFlowBtn').click();
  await waitTermAtLeast(page, tBefore + 1);
  await page.waitForTimeout(250);
  await pauseFlow(page);
  assert(await page.locator('.side-tab.active').innerText().then((t) => t.includes('检查器')), '换届期间仍停在检查器标签');
  assert(await page.locator('#f-district-name').inputValue() === districtName, '正在查看的选区检查器没有跳回总览');
  assert(await page.locator('.inspector-details').first().evaluate((el) => el.open), '检查器里打开的详细信息没有被收起');
  assert(await page.locator('#panelScroll').evaluate((el) => el.scrollTop) === inspectorScroll, '检查器滚动位置不变');
  assert(await page.locator('#timeNewReport').isHidden(), '跟随最新时在检查器页不出现滞后的“新报告”提示');
  assert((await page.locator('#timeDock').getAttribute('data-state')) === 'paused', '最终时间处于暂停状态');
  await page.locator('.side-tab[data-tab="observe"]').click();
  await page.waitForTimeout(250);
  assert((await page.locator('.report-title').innerText()).includes(`第 ${tBefore + 1} 届`), '切回观察台直接显示最新一届，无需再点跳转');
  assert(await page.locator('#timeNewReport').isHidden(), '切回观察台后仍保持最新');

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
