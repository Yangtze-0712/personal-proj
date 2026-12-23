'use strict';

/*
 * 状态与离线检查：可暂停的时间流动、调速、刷新恢复、重置基线、file:// 直接打开。
 * 需先启动 scripts/serve.mjs。用法：node scripts/state-check.cjs
 */
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');

const EDGE = process.env.EDGE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = process.env.CW_URL || 'http://127.0.0.1:4318/dist/index.html';
const OUT = path.resolve(process.env.CW_SHOTS || path.join(__dirname, '..', 'shots'));

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERT: ${msg}`);
  console.log(`  ✔ ${msg}`);
}

const getSaved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('constitution-workshop-v1') || 'null'));
const termNumber = async (page) => {
  const text = await page.locator('#statusTerm').innerText();
  const m = text.match(/(\d+)/);
  return m ? Number(m[1]) : 0;
};

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(`PAGEERROR ${err.message}`));
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`CONSOLE ${msg.text()}`); });

  console.log('1) 时间流动：可随时开始、持续运行与暂停');
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForTimeout(800);
  assert(await page.locator('#timeDock').getAttribute('data-state') === 'paused', '初始时间暂停');
  assert((await page.locator('#timeStatus').innerText()).includes('尚未开始'), '初始状态显示“时间尚未开始”');
  assert((await page.locator('#autoBtn .auto-label').innerText()) === '让时间流动', '顶栏主按钮提示“让时间流动”');
  await page.locator('#autoBtn').click();
  await page.waitForFunction(() => (document.querySelector('#statusTerm').textContent.match(/\d+/) || [0])[0] >= 2, null, { timeout: 12000 });
  assert(await page.locator('#timeDock').getAttribute('data-state') === 'flowing', '时间流动中，倒计时钟处于流动状态');
  assert((await page.locator('#autoBtn .auto-label').innerText()) === '暂停时间', '流动中顶栏按钮变成“暂停时间”');
  assert((await page.locator('#timeStatus').innerText()).includes('时间流动中'), '时间面板显示“时间流动中”');
  assert((await page.locator('#timeCountdown').innerText()).includes('距下一届'), '时间面板显示距下一届的倒计时');
  await page.waitForTimeout(350); // 等积木的入场动画结束再截图
  await page.screenshot({ path: path.join(OUT, '29-time-flow-running.png') });

  // 暂停后，时间必须真的停住；这就是“可随时暂停”的验收。
  await page.locator('#timeFlowBtn').click();
  await page.waitForTimeout(250);
  const pausedTerm = await termNumber(page);
  await page.waitForTimeout(3400);
  assert(await termNumber(page) === pausedTerm, '暂停后等待 3.4 秒，届次没有再自动推进');
  assert(await page.locator('#timeDock').getAttribute('data-state') === 'paused', '时间面板回到暂停状态');
  assert((await page.locator('#timeStatus').innerText()).includes('时间已暂停'), '时间面板显示“时间已暂停”');
  assert((await page.locator('#autoBtn .auto-label').innerText()) === '让时间流动', '顶栏按钮恢复为“让时间流动”');
  assert((await page.locator('#timeCountdown').innerText()).includes('按播放继续'), '暂停后提示可按播放继续');
  const pausedState = (await getSaved(page)).state;
  assert(pausedState.runtime.term === pausedTerm && pausedState.runtime.history.length === pausedTerm, '保存的状态停在暂停那一届');
  assert(pausedState.runtime.history.some((r) => (r.events || []).length > 0), '时间流动产生的报告包含随机事件');
  await page.screenshot({ path: path.join(OUT, '11-time-paused.png') });

  console.log('2) 流速切换：4× 时每届更快，但仍可暂停');
  await page.locator('.time-speed [data-speed="4"]').click();
  await page.waitForTimeout(100);
  assert((await page.locator('.time-speed button.is-active').innerText()) === '4×', '流速按钮切到 4×');
  const beforeFast = await termNumber(page);
  const fastStart = Date.now();
  await page.locator('#timeFlowBtn').click();
  await page.waitForFunction((n) => (document.querySelector('#statusTerm').textContent.match(/\d+/) || [0])[0] > n, beforeFast, { timeout: 4000 });
  const fastElapsed = Date.now() - fastStart;
  assert(fastElapsed < 2500, `4× 流速下下一届在 ${fastElapsed}ms 内到来（1× 基准约 3000ms）`);
  await page.locator('#timeFlowBtn').click();
  await page.waitForTimeout(250);
  assert(await page.locator('#timeDock').getAttribute('data-state') === 'paused', '4× 流速下依然可以随时暂停');

  console.log('3) 刷新页面：恢复推演进度、事件与上次的观察台视角');
  const beforeReloadTerm = await termNumber(page);
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(900);
  assert(await termNumber(page) === beforeReloadTerm, '刷新后状态恢复到暂停时的届次');
  assert((await page.locator('.side-tab.active').innerText()).includes('观察台'), '刷新后仍在观察台');
  assert((await page.locator('.report-title').innerText()).includes(`第 ${beforeReloadTerm} 届`), '刷新后能看到最新一届报告');
  assert(await page.locator('#timeDock').getAttribute('data-state') === 'paused', '刷新后时间保持暂停，不会无提示地自动开跑');
  const reloaded = (await getSaved(page)).state;
  assert((reloaded.runtime.events || []).length > 0, '刷新后事件记录仍在');
  assert((reloaded.runtime.history[reloaded.runtime.history.length - 1].events || []).length > 0, '刷新后报告仍带当届事件');

  console.log('4) 重置推演：届次、法律、事件与支持率回到第 0 届');
  await page.locator('#resetRunBtn').click();
  await page.waitForTimeout(450);
  assert((await page.locator('#statusTerm').innerText()).includes('尚未'), '重置后显示尚未推演');
  assert(await page.locator('.report-empty').count() === 1, '观察台回到“还没有开始运转”');
  assert((await page.locator('#timeStatus').innerText()).includes('尚未开始'), '重置后时间面板回到“尚未开始”');
  const reset = await getSaved(page);
  assert(reset.state.runtime.term === 0 && reset.state.runtime.history.length === 0, '历史与届次清空');
  assert((reset.state.runtime.events || []).length === 0, '随机事件记录清空');
  for (const d of reset.state.districts) {
    const base = reset.state.baselineSupport[d.id];
    assert(Object.keys(base).every((pid) => Math.abs(d.support[pid] - base[pid]) < 0.001), `${d.name} 支持率恢复基线`);
  }
  assert(Math.abs(reset.state.districts[0].support.p_dawn - 35) < 0.001, '北岸区启明党回到 35%');

  console.log('5) 离线单文件：直接用 file:// 打开也能推演与产生事件');
  const offline = await context.newPage();
  const offlineErrors = [];
  offline.on('pageerror', (err) => offlineErrors.push(err.message));
  offline.on('console', (msg) => { if (msg.type() === 'error') offlineErrors.push(msg.text()); });
  const fileUrl = pathToFileURL(path.join(__dirname, '..', 'dist', 'index.html')).href;
  await offline.goto(fileUrl, { waitUntil: 'load' });
  await offline.waitForTimeout(900);
  assert(await offline.locator('.node').count() === 7, 'file:// 页面加载出 7 个默认积木');
  assert(await offline.locator('.template-btn').count() === 4, 'file:// 页面加载出 4 个预设');
  assert(await offline.locator('#timeDock').count() === 1, 'file:// 页面也有时间流动面板');
  await offline.locator('#runTermBtn').click();
  await offline.waitForTimeout(550);
  assert((await offline.locator('.report-title').innerText()).includes('第 1 届'), 'file:// 下可正常推演');
  assert(await offline.locator('.bill-card').count() === 13, 'file:// 下报告列出 13 张法案卡');
  assert(await offline.locator('.event-list .event-card').count() >= 3, 'file:// 下报告包含每区至少一件随机事件');
  assert(offlineErrors.length === 0, 'file:// 下没有控制台错误');
  await offline.screenshot({ path: path.join(OUT, '15-offline-file-report.png') });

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
