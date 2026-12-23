'use strict';

/*
 * 浏览器冒烟测试：用本机 Edge（Playwright core）打开单文件网页，
 * 走一遍关键交互并保存截图。运行前请先启动 scripts/serve.mjs。
 * 用法：node scripts/smoke.cjs <base-url> [out-dir]
 */
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright-core');

const BASE = process.argv[2] || 'http://127.0.0.1:4318/dist/index.html';
const OUT = path.resolve(process.argv[3] || path.join(__dirname, '..', 'shots'));
const EDGE = process.env.EDGE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERT: ${msg}`);
  console.log(`  ✔ ${msg}`);
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(`PAGEERROR ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`CONSOLE ${msg.text()}`);
  });

  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForTimeout(900);

  console.log('1) 初始画面');
  await page.screenshot({ path: path.join(OUT, '01-initial.png') });
  assert(await page.locator('.node').count() === 7, '默认示例画出 3 个选区 + 4 个议会');
  assert(await page.locator('.node.district').count() === 3, '有 3 个选区积木');
  assert(await page.locator('.node.council').count() === 4, '有 4 个议事机构积木');
  assert(await page.locator('.edge-path').count() === 6, '画出 6 条选举连线');
  assert(await page.locator('#validationBanner').isHidden(), '初始制度通过体检，不显示错误提示');
  assert(await page.locator('.template-btn').count() === 4, '积木盒有 4 个实验预设（含两院制「双河联邦」）');
  assert(await page.locator('#palette [data-add="national"]').count() === 1, '积木盒新增独立的「国家议会」积木');
  const box1 = await page.locator('.node').first().boundingBox();
  assert(box1 && box1.width > 120 && box1.height > 80, '节点在 1440×900 画布内正常缩放显示');

  console.log('2) 运行第一届');
  await page.locator('#runTermBtn').click();
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(OUT, '02-report.png') });
  assert((await page.locator('.side-tab.active').innerText()).includes('观察台'), '推演后自动切到观察台');
  assert(await page.locator('.bill-card').count() > 0, '观察台列出本届法案卡片');
  assert(await page.locator('.election-card').count() === 4, '列出 4 个议会的选举结果');
  assert((await page.locator('.report-title').innerText()).includes('第 1 届'), '报告标题显示第 1 届');
  const status = await page.locator('#statusTerm').innerText();
  assert(status.includes('1'), '顶栏状态显示已推演 1 届');

  console.log('3) 返回检查器并选中选区');
  await page.locator('.node.district').first().click({ position: { x: 40, y: 28 } });
  await page.waitForTimeout(250);
  assert((await page.locator('.side-tab.active').innerText()).includes('检查器'), '点击节点切回检查器');
  assert(await page.locator('[data-field="popWan"]').count() === 1, '选区检查器显示人口输入框');
  const oldPop = await page.locator('[data-field="popWan"]').inputValue();
  await page.locator('[data-field="popWan"]').fill('120');
  await page.locator('[data-field="popWan"]').blur();
  await page.waitForTimeout(300);
  assert(oldPop !== '120', '可以修改选区人口');
  assert((await page.locator('#statusTerm').innerText()).includes('尚未'), '改规则后推演归零');
  assert((await page.locator('.node.district').first().innerText()).includes('120'), '节点卡片同步显示新人口');
  await page.screenshot({ path: path.join(OUT, '03-district-inspector.png') });

  console.log('4) 议案详情、自动推演入口与帮助');
  await page.locator('#runTermBtn').click();
  await page.waitForTimeout(500);
  await page.locator('.topbar [data-action="open-help"]').click();
  await page.waitForTimeout(250);
  assert(await page.locator('.modal').isVisible(), '玩法说明弹窗能打开');
  assert((await page.locator('.modal').innerText()).includes('共享权责'), '玩法说明解释了共享权责与分级立法');
  await page.screenshot({ path: path.join(OUT, '04-help.png') });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  assert(await page.locator('.modal').count() === 0, 'Escape 可关闭说明弹窗');

  if (errors.length) {
    console.error('\n浏览器控制台错误：');
    errors.forEach((e) => console.error('  ' + e));
    process.exitCode = 1;
  } else {
    console.log('\n浏览器控制台没有错误。');
  }
  await browser.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
