'use strict';

/*
 * 时间流动 / 事件框浏览器测试：开始与暂停、随机事件影响支持率、逐法案回响、
 * 事件开关与换随机种子。需先启动 scripts/serve.mjs。
 * 用法：node scripts/time-events-check.cjs
 */
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright-core');

const EDGE = process.env.EDGE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = process.env.CW_URL || 'http://127.0.0.1:4318/dist/index.html';
const OUT = path.resolve(process.env.CW_SHOTS || path.join(__dirname, '..', 'shots'));
const assert = (cond, msg) => { if (!cond) throw new Error('ASSERT: ' + msg); console.log('  ✔ ' + msg); };
const getSaved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('constitution-workshop-v1') || 'null'));
const termNumber = async (page) => Number((await page.locator('#statusTerm').innerText()).match(/\d+/) || [0])[0];
const waitPaused = async (page) => {
  await page.waitForTimeout(250);
  assert(await page.locator('#timeDock').getAttribute('data-state') === 'paused', '时间处于暂停状态');
};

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

  console.log('1) 时间面板与事件框初始状态');
  assert(await page.locator('#timeDock').count() === 1, '画布上有时间流动面板');
  assert(await page.locator('#timeFlowBtn').count() === 1, '面板有关键的播放/暂停按钮');
  assert((await page.locator('#timeLatestText').innerText()).includes('还没有事件'), '尚未推演时显示还没有事件');
  assert(await page.locator('.side-tab[data-tab="events"]').count() === 1, '侧栏出现“事件框”标签');
  await page.screenshot({ path: path.join(OUT, '26-time-dock-initial.png') });
  await page.locator('.side-tab[data-tab="events"]').click();
  await page.waitForTimeout(250);
  assert(await page.locator('.event-empty-card').count() === 1, '未推演时事件框给出空状态引导');
  assert(await page.locator('.event-empty-card [data-action="toggle-auto"]').count() === 1, '空状态引导里可以直接开始时间流动');

  console.log('2) 开始时间流动；第 1 届产生本区随机事件与逐法案回响');
  await page.locator('.event-empty-card [data-action="toggle-auto"]').click();
  await page.waitForFunction(() => (document.querySelector('#statusTerm').textContent.match(/\d+/) || [0])[0] >= 1, null, { timeout: 4000 });
  await page.locator('#timeFlowBtn').click();
  await waitPaused(page);
  let st = (await getSaved(page)).state;
  let report = st.runtime.history[st.runtime.history.length - 1];
  assert(st.runtime.term >= 1, '时间流动至少完成了第 1 届');
  assert((await page.locator('.side-tab.active').innerText()).includes('观察台'), '开始流动后的首届会自动打开观察台');
  assert(report.events.length >= st.districts.length, '本届每个选区都发生了至少 1 件随机事件');
  for (const d of st.districts) {
    assert(report.events.some((e) => e.districtId === d.id), `${d.name} 有本区事件`);
  }
  for (const e of report.events) {
    assert(e.gainerId && e.loserId && e.gainerId !== e.loserId, '事件涉及两个不同的政党');
    const gain = e.effects.find((x) => x.partyId === e.gainerId && x.delta > 0);
    const loss = e.effects.find((x) => x.partyId === e.loserId && x.delta < 0);
    assert(gain && loss, '事件让得利党上升、失分党下降');
    assert(e.headline.includes(e.districtName), '事件标题点名发生的选区');
  }
  for (const d of st.districts) {
    assert(Object.keys(report.eventSupportChanges[d.id] || {}).length > 0, `${d.name} 的事件确实改变了本区支持率`);
    assert(Object.values(st.districts.find((x) => x.id === d.id).support).reduce((a, b) => a + b, 0).toFixed(1) === '100.0', `${d.name} 支持率仍合计 100`);
  }
  assert(Object.values(report.billSupportChanges).some((m) => Object.keys(m).length), '本届有法案改变了支持率');
  const passed = report.laws.find((b) => Object.values(b.supportChanges || {}).some((m) => Object.keys(m).length));
  assert(passed, '至少一张通过的法案带有逐案 supportChanges');
  assert(await page.locator('.event-list .event-card').count() === report.events.length, '观察台列出本届全部随机事件');
  assert(await page.locator('.bill-card .bill-support').count() >= 1, '通过的法案卡显示“通过后的民意回响”');
  assert((await page.locator('#timeLatestText').innerText()).includes(`第 ${report.term} 届`), '时间面板的最新事件条同步更新');
  await page.locator('.event-list .event-card').first().scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(OUT, '28-report-with-events.png') });

  console.log('3) 事件框：按届回看事件与法案回响');
  await page.locator('.side-tab[data-tab="events"]').click();
  await page.waitForTimeout(300);
  const allEvents = st.runtime.history.flatMap((r) => r.events || []);
  assert(await page.locator('#panel .event-card').count() === allEvents.length, '事件框列出至今全部随机事件');
  assert(await page.locator('#panel .event-card .delta-chip').count() >= allEvents.length * 2, '每件事件卡显示得利/失分政党的支持率变化');
  const echoCards = await page.locator('#panel .bill-echo-card').count();
  assert(echoCards >= 1, '事件框列出至少一条法案回响');
  assert((await page.locator('#panel .bill-echo-card').first().innerText()).includes('回响'), '法案回响卡标明来自法案');
  assert(await page.locator('#panel .event-term').count() === st.runtime.history.length, '事件框按届分组');
  await page.screenshot({ path: path.join(OUT, '27-events-box.png') });
  await page.locator('#timeLatest').click();
  await page.waitForTimeout(250);
  assert((await page.locator('.side-tab.active').innerText()).includes('事件框'), '点击最新事件条可打开事件框');

  console.log('4) 关闭随机事件：法案与时间仍继续，但不再产生事件');
  await page.locator('.side-tab[data-tab="society"]').click();
  await page.waitForTimeout(250);
  assert(await page.locator('#f-meta-events').count() === 1, '社会设定里有“选区随机事件”开关');
  await page.locator('#f-meta-events').uncheck();
  await page.waitForTimeout(400);
  st = (await getSaved(page)).state;
  assert(st.meta.eventsEnabled === false, '关闭开关已保存');
  assert(st.runtime.term === 0 && st.runtime.history.length === 0, '开关改动后推演归零');
  assert((st.runtime.events || []).length === 0, '关闭后事件记录清空');
  await page.locator('#runTermBtn').click();
  await page.waitForTimeout(550);
  st = (await getSaved(page)).state;
  report = st.runtime.history[0];
  assert(report.events.length === 0, '关闭事件时本届报告没有随机事件');
  assert(Object.values(report.eventSupportChanges).every((m) => Object.keys(m).length === 0), '关闭事件时没有事件支持率变化');
  assert(report.supportChanges && Object.values(report.supportChanges).some((m) => Object.keys(m).length), '关闭事件时法案仍会改变支持率');
  assert((await page.locator('.event-list .event-card').count()) === 0, '观察台的本届事件区为空');
  await page.locator('.side-tab[data-tab="events"]').click();
  await page.waitForTimeout(250);
  assert(await page.locator('#panel .event-disabled-note').count() === 1, '事件框提示随机事件已关闭');
  assert(await page.locator('#panel .event-card').count() === 0, '关闭时事件框不再有事件卡');
  await page.screenshot({ path: path.join(OUT, '30-events-disabled.png') });

  console.log('5) 重新开启并换一组随机种子');
  await page.locator('.side-tab[data-tab="society"]').click();
  await page.waitForTimeout(250);
  await page.locator('#f-meta-events').check();
  await page.waitForTimeout(400);
  assert((await getSaved(page)).state.meta.eventsEnabled === true, '重新开启随机事件');
  await page.locator('#runTermBtn').click();
  await page.waitForTimeout(550);
  const eventsA = (await getSaved(page)).state.runtime.history[0].events.map((e) => e.headline);
  const seedA = (await getSaved(page)).state.meta.eventSeed;
  await page.locator('.side-tab[data-tab="events"]').click();
  await page.waitForTimeout(250);
  await page.locator('[data-action="reroll-events"]').click();
  await page.waitForTimeout(400);
  st = (await getSaved(page)).state;
  assert(st.meta.eventSeed !== seedA, '“换一组随机事件”改变了事件种子');
  assert(st.runtime.term === 0 && st.runtime.history.length === 0, '换种子后推演归零');
  assert((st.runtime.events || []).length === 0, '换种子清空旧事件');
  await page.locator('#runTermBtn').click();
  await page.waitForTimeout(550);
  st = (await getSaved(page)).state;
  const eventsB = st.runtime.history[0].events.map((e) => e.headline);
  assert(eventsB.length >= st.districts.length, '新种子下仍有每区至少一件事件');
  assert(JSON.stringify(eventsA) !== JSON.stringify(eventsB), '新种子产生了不同的事件序列');
  await page.screenshot({ path: path.join(OUT, '31-new-event-seed.png') });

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
