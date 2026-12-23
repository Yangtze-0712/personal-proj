'use strict';

/*
 * 国家议会一院制 / 两院制浏览器测试：
 * 国家议会的改名、一院制预设、类型选择框、一院制正常立法、一院制改为两院制、只能有一个国家议会。
 * 需先启动 scripts/serve.mjs。用法：node scripts/national-parliament-check.cjs
 */
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright-core');

const EDGE = process.env.EDGE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = process.env.CW_URL || 'http://127.0.0.1:4318/dist/index.html';
const OUT = path.resolve(process.env.CW_SHOTS || path.join(__dirname, '..', 'shots'));
const assert = (cond, msg) => { if (!cond) throw new Error('ASSERT: ' + msg); console.log('  ✔ ' + msg); };
const getSaved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('constitution-workshop-v1') || 'null'));

async function dragPort(page, fromSelector, targetSelector) {
  const from = await page.locator(fromSelector).boundingBox();
  const to = await page.locator(targetSelector).boundingBox();
  if (!from || !to) throw new Error('dragPort: missing box ' + fromSelector + ' / ' + targetSelector);
  const sx = from.x + from.width / 2, sy = from.y + from.height / 2;
  const tx = to.x + to.width / 2, ty = to.y + 34;
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  await page.mouse.move(sx + 8, sy - 8, { steps: 4 });
  await page.mouse.move((sx + tx) / 2, (sy + ty) / 2, { steps: 10 });
  await page.mouse.move(tx, ty, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(450);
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

  console.log('1) 默认「河口共和国」：国家议会可以是一院制');
  const paletteText = await page.locator('#palette [data-add="national"]').innerText();
  assert(paletteText.includes('国家议会') && !paletteText.includes('国家级机关'), '积木盒把积木改名为「国家议会」');
  const nationalNode = page.locator('.node.council').filter({ hasText: '河口国民议会' });
  assert(await nationalNode.count() === 1, '默认制度有一块国家议会积木');
  assert((await nationalNode.innerText()).includes('国家议会') && (await nationalNode.innerText()).includes('一院制'), '默认河口国民议会显示为“国家议会 · 一院制”');
  assert(!(await nationalNode.innerText()).includes('国家级机关'), '画布不再出现旧名称“国家级机关”');
  const localNode = page.locator('.node.council').filter({ hasText: '北岸区议会' });
  assert((await localNode.innerText()).includes('议事机构') && !(await localNode.innerText()).includes('国家议会'), '地方议会仍标为普通“议事机构”');
  let st = (await getSaved(page)).state;
  assert(st.councils.find((c) => c.id === 'c_national').national === true, '预设数据把河口国民议会标记为国家议会');
  assert(st.councils.find((c) => c.id === 'c_north').national === undefined, '地方议会没有被误标成国家议会');
  assert(st.bicameralBodies.length === 0, '一院制国家议会不是 bicameralBodies 记录');
  assert(await page.locator('#validationBanner').isHidden(), '一院制国家议会预设通过体检');
  await page.screenshot({ path: path.join(OUT, '33-national-unicameral-default.png') });

  console.log('2) 已有一个国家议会时，不能再添加第二个');
  await page.locator('#palette [data-add="national"]').click();
  await page.waitForTimeout(250);
  assert(await page.locator('.national-choice').count() === 0, '已有国家议会时不再弹出类型选择框');
  assert((await page.locator('#toast').innerText()).includes('已经有一个国家议会'), '提示每个制度只能有一个国家议会');

  console.log('3) 一院制国家议会可在检查器里改为两院制，且保持国家层级');
  await nationalNode.click({ position: { x: 60, y: 26 } });
  await page.waitForTimeout(300);
  assert((await page.locator('.inspector-head').innerText()).includes('国家议会'), '一院制国家议会检查器显示国家议会徽章');
  assert((await page.locator('.inspector-head').innerText()).includes('一院制'), '检查器标明当前是一院制');
  assert(await page.locator('[data-action="make-bicameral"]').count() === 1, '一院制国家议会检查器有“改为两院制”');
  await page.locator('[data-action="make-bicameral"]').click();
  await page.waitForTimeout(800);
  st = (await getSaved(page)).state;
  assert(st.bicameralBodies.length === 1 && st.bicameralBodies[0].kind === 'national', '升格后的两院制机关仍登记为国家层级');
  assert(st.bicameralBodies[0].name === '河口国民议会', '国家议会名称沿用河口国民议会');
  const lower = st.councils.find((c) => c.bicameralId === st.bicameralBodies[0].id && c.chamber === 'lower');
  const upper = st.councils.find((c) => c.bicameralId === st.bicameralBodies[0].id && c.chamber === 'upper');
  assert(lower && lower.national === undefined && upper, '升格后两个议院记录存在，且不再标成一院制国家议会');
  assert(await page.locator('.node.bicameral.national').count() === 1, '画布上出现两院制国家议会卡片');
  assert((await page.locator('.node.bicameral').innerText()).includes('国家议会'), '两院制卡片徽章同样是“国家议会”');
  assert(await page.locator('#validationBanner').isHidden(), '国家议会升格为两院制后仍通过体检');
  await page.screenshot({ path: path.join(OUT, '36-national-bicameral-from-onehouse.png') });

  console.log('4) 空白制度：点「国家议会」先选一院或两院');
  await page.locator('[data-template="blank"]').click();
  await page.waitForTimeout(450);
  await page.locator('#emptyState [data-add="district"]').click();
  await page.waitForTimeout(400);
  await page.locator('#palette [data-add="national"]').click();
  await page.waitForTimeout(300);
  assert(await page.locator('.national-chooser-modal').isVisible(), '点「国家议会」弹出类型选择框');
  assert(await page.locator('.national-choice').count() === 2, '选择框有一院制与两院制两个选项');
  const chooserText = await page.locator('.national-chooser-modal').innerText();
  assert(chooserText.includes('一院制国家议会') && chooserText.includes('两院制国家议会'), '两个选项文案清楚');
  await page.screenshot({ path: path.join(OUT, '35-national-chooser.png') });
  // 先取消一次：不应该创建积木。
  await page.locator('.national-chooser-modal .modal-close').click();
  await page.waitForTimeout(250);
  assert(await page.locator('.national-chooser-modal').count() === 0, '可取消类型选择');
  assert(await page.locator('.node.council').count() === 0, '取消后没有添加任何议会');
  assert((await getSaved(page)).state.councils.length === 0, '取消不会改状态');

  console.log('5) 选择一院制国家议会：接线、体检并单独成法');
  await page.locator('#palette [data-add="national"]').click();
  await page.waitForTimeout(250);
  await page.locator('.national-choice[data-kind="unicameral"]').click();
  await page.waitForTimeout(650);
  assert(await page.locator('.node.council').count() === 1 && await page.locator('.node.bicameral').count() === 0, '添加的是一块一院制国家议会');
  assert((await page.locator('.node.council').innerText()).includes('国家议会') && (await page.locator('.node.council').innerText()).includes('一院制'), '新积木标为“国家议会 · 一院制”');
  st = (await getSaved(page)).state;
  const newNational = st.councils[0];
  const newDistrictId = st.districts[0].id;
  assert(newNational.national === true && newNational.bicameralId === undefined && st.bicameralBodies.length === 0, '新国家议会保存为一院制国家议会记录');
  assert(newNational.seats === 31 && newNational.issues.length === 4, '新国家议会带默认席位与全部共同权责，可继续编辑');
  assert((await page.locator('#validationBanner').innerText()).includes('还没有选民来源'), '新国家议会提示尚无选民来源');
  await dragPort(page, '.node.district .port.out', '.node.council');
  st = (await getSaved(page)).state;
  assert(st.links.some((l) => l.from === newDistrictId && l.to === newNational.id), '可以把选区来源接到一院制国家议会');
  assert(await page.locator('#validationBanner').isHidden(), '一院制国家议会接上来源后通过体检');
  await page.screenshot({ path: path.join(OUT, '34-national-unicameral-built.png') });
  await page.locator('#runTermBtn').click();
  await page.waitForTimeout(650);
  st = (await getSaved(page)).state;
  assert(st.runtime.term === 1, '一院制国家议会可以参与推演');
  assert(st.runtime.history[0].bills.some((b) => b.councilId === newNational.id && !b.bicameral), '一院制国家议会提出并审议普通法案');
  assert(st.runtime.history[0].bills.some((b) => b.councilId === newNational.id && b.passed), '一院制国家议会可以单独成法，无需上院');
  assert(await page.locator('.bill-card').count() > 0 && await page.locator('.bicameral-bill').count() === 0, '报告用普通一院制法案卡显示');
  assert(await page.locator('#statusTerm').innerText().then((t) => t.includes('1')), '一院制国家议会推演产生第 1 届报告');
  await page.screenshot({ path: path.join(OUT, '37-national-unicameral-report.png') });

  console.log('6) 一院制国家议会仍受“最多一个国家议会”约束');
  await page.locator('#palette [data-add="national"]').click();
  await page.waitForTimeout(250);
  assert(await page.locator('.national-choice').count() === 0, '已有一院制国家议会时不能再添加第二个');
  assert((await page.locator('#toast').innerText()).includes('已经有一个国家议会'), '提示国家议会只能有一个');
  st = (await getSaved(page)).state;
  assert(st.councils.length === 1 && st.bicameralBodies.length === 0, '没有多出任何国家议会');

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
