'use strict';
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { chromium } = require('playwright-core');
const sim = require('../src/sim.js');
const presets = require('../src/presets.js');
const EDGE = process.env.EDGE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = process.env.CW_URL || 'http://127.0.0.1:4318/dist/index.html';
const OUT = path.join(__dirname, '..', 'shots');
const assert = (c, m) => { if (!c) throw new Error('ASSERT: ' + m); console.log('  ✔ ' + m); };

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
  await page.waitForTimeout(400);
}

function savedState(page) {
  return page.evaluate(() => JSON.parse(localStorage.getItem('constitution-workshop-v1')).state);
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message + '\n' + e.stack));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('CONSOLE ' + m.text()); });
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForTimeout(800);

  console.log('A. 切换青川市，改选制为单名多数，再改回比例制');
  await page.locator('[data-template="qingchuan"]').click();
  await page.waitForTimeout(500);
  assert(await page.locator('.node').count() === 4, '青川市有 4 个积木');
  assert(await page.locator('.edge-path').count() === 3, '青川市有 3 条直选连线');
  await page.locator('.node.council').click({ position: { x: 60, y: 26 } });
  await page.waitForTimeout(200);
  assert(await page.locator('[data-field="seats"]').inputValue() === '39', '市议会默认 39 席');
  await page.locator('[data-field="method"]').selectOption('fptp');
  await page.waitForTimeout(350);
  assert(await page.locator('#f-council-seats').isDisabled(), '单名多数制下席位输入被锁定');
  assert(await page.locator('#f-council-seats').inputValue() === '3', '单名多数制自动改为 3 席');
  const st1 = await savedState(page);
  assert(st1.councils[0].seats === 3 && st1.councils[0].method === 'fptp', '状态里已改为 3 席 fptp');
  await page.screenshot({ path: path.join(OUT, '05-fptp.png') });
  await page.locator('#runTermBtn').click();
  await page.waitForTimeout(600);
  assert((await page.locator('.report-title').innerText()).includes('第 1 届'), '单名多数制也能推演');
  assert(await page.locator('.election-card').count() === 1, '选举结果有一张卡');
  assert((await page.locator('.election-card').innerText()).includes('→'), '单名多数制列出各选区胜者');
  await page.locator('.node.council').click({ position: { x: 60, y: 26 } });
  await page.waitForTimeout(250);
  await page.locator('[data-field="method"]').selectOption('pr_national');
  await page.waitForTimeout(300);
  assert(!(await page.locator('#f-council-seats').isDisabled()), '改回比例制后席位可编辑');
  await page.locator('#f-council-seats').fill('39');
  await page.locator('#f-council-seats').blur();
  await page.waitForTimeout(300);

  console.log('B. 添加地方议会并拖线连接一个选区');
  await page.locator('#palette [data-add="council"]').click();
  await page.waitForTimeout(450);
  assert(await page.locator('.node.council').count() === 2, '画布上有两个议会');
  assert((await page.locator('#validationBanner').innerText()).includes('还没有选民来源'), '新议会提示没有来源');
  const newCouncil = page.locator('.node.council').filter({ hasText: '议会 2' });
  const firstDistrict = page.locator('.node.district').first();
  await dragPort(page, '.node.district:first-child .port.out', '.node.council:has-text("议会 2")');
  await page.waitForTimeout(500);
  const st2 = await savedState(page);
  assert(st2.councils.length === 2, '状态里有两个议会');
  assert(st2.links.some((l) => l.from === 'd_pine' && l.to === st2.councils[1].id), '拖线成功创建 d_pine→新议会 的连接');
  assert((await page.locator('.source-list').innerText()).includes('松岭区'), '检查器显示选民来源为松岭区');
  assert((await page.locator('#validationBanner').innerText()).includes('还没有权责议题'), '连接后提示还需指定权责议题');
  await page.screenshot({ path: path.join(OUT, '06-new-council.png') });

  console.log('C. 共享权责：地方议会无需市议会“让出”议题，两级可以同时持有同一议题');
  const localCard = page.locator('.check-card').filter({ hasText: '地方分权' });
  const localCheck = localCard.locator('input');
  assert(!(await localCheck.isDisabled()), '同一议题可以由地方议会与市议会同时持有');
  assert((await localCard.innerText()).includes('共享：青川市议会'), '议题卡注明青川市议会也持有该议题');
  await localCheck.check();
  await page.waitForTimeout(350);
  assert(await page.locator('#validationBanner').isHidden(), '两级共享同一议题后体检通过');
  const stShared = await savedState(page);
  assert(stShared.councils[0].issues.includes('i_local') && stShared.councils[1].issues.includes('i_local'), '市、区两级同时持有地方分权');
  await page.locator('#runTermBtn').click();
  await page.waitForTimeout(700);
  const st3 = await savedState(page);
  assert(st3.runtime.term === 1, '两级议会同时开会并产生第 1 届报告');
  assert(await page.locator('.election-card').count() === 2, '报告中有两个议会的选举结果');
  assert(st3.runtime.policies.d_pine.i_local === 1, '地方议会通过的法案把本辖区的地方分权刻度拨到 +1');
  assert(st3.runtime.policies.d_port.i_local === 0, '同议题在辖区外没有生效：河埠区仍为 0');
  assert(st3.runtime.policies.d_lake.i_local === 0, '同议题在辖区外没有生效：湖心区仍为 0');
  assert((await page.locator('.bill-list').innerText()).includes('议会 2'), '报告里出现地方议会通过的法案卡');
  await page.screenshot({ path: path.join(OUT, '07-two-councils-report.png') });

  console.log('D. 拖动节点并检查边重新连接');
  const city = page.locator('.node.council').filter({ hasText: '青川市议会' });
  const oldBox = await city.boundingBox();
  await page.mouse.move(oldBox.x + 90, oldBox.y + 28);
  await page.mouse.down();
  await page.mouse.move(oldBox.x + 150, oldBox.y + 58, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  const newBox = await city.boundingBox();
  assert(Math.abs((newBox.x - oldBox.x) - 60) < 3 && Math.abs((newBox.y - oldBox.y) - 30) < 3, '节点被拖动约 (60,30)');
  const st4 = await savedState(page);
  assert(Number.isFinite(st4.councils[0].x), '拖动后的坐标已保存');
  await page.screenshot({ path: path.join(OUT, '08-dragged.png') });

  console.log('E. 社会设定：增议题、增政党、改立场');
  await page.locator('.side-tab[data-tab="society"]').click();
  await page.waitForTimeout(250);
  const before = await savedState(page);
  await page.locator('[data-action="add-issue"]').click();
  await page.waitForTimeout(250);
  assert((await savedState(page)).issues.length === before.issues.length + 1, '添加了一个新议题');
  await page.locator('[data-action="add-party"]').click();
  await page.waitForTimeout(250);
  const after = await savedState(page);
  assert(after.parties.length === before.parties.length + 1, '添加了一个新政党');
  assert(after.districts.every((d) => d.support[after.parties[after.parties.length - 1].id] === 0), '新政党初始支持率为 0');
  const firstRange = page.locator('.pos-range').first();
  await firstRange.focus();
  await firstRange.press('Home');
  await firstRange.press('ArrowRight');
  await firstRange.blur();
  await page.waitForTimeout(350);
  const st5 = await savedState(page);
  assert(st5.parties[0].pos[st5.issues[0].id] === -1, '键盘调整立场并保存为 -1');
  const effectSelect = page.locator('#f-meta-effect');
  assert(await effectSelect.count() === 1, '社会设定里有“重叠立法的效力规则”下拉框');
  assert(await effectSelect.locator('option').count() === 3, '提供三种效力规则可选');
  await effectSelect.selectOption('higher');
  await page.waitForTimeout(350);
  assert((await savedState(page)).meta.effectRule === 'higher', '切换为「上级法优先」并保存，推演归零');
  await page.locator('#f-meta-effect').selectOption('later');
  await page.waitForTimeout(350);
  assert((await savedState(page)).meta.effectRule === 'later', '可以切回「后法修正现状」');
  await page.screenshot({ path: path.join(OUT, '09-society.png') });

  console.log('F. 导出、清空后导入');
  const dlPromise = page.waitForEvent('download');
  await page.locator('.topbar [data-action="export-json"]').click();
  const dl = await dlPromise;
  const exportPath = path.join(os.tmpdir(), 'constitution-workshop-test-export.json');
  await dl.saveAs(exportPath);
  const exported = JSON.parse(fs.readFileSync(exportPath, 'utf8'));
  assert(exported.state && exported.state.meta.title === '青川市', '导出的蓝图包含制度标题');
  assert(exported.state.runtime === undefined, '蓝图不包含已经推演的历史');
  assert(exported.state.baselineSupport !== undefined, '蓝图包含初始社会支持率基线');
  await page.locator('[data-template="hekou"]').click();
  await page.waitForTimeout(400);
  assert((await savedState(page)).meta.title === '河口共和国', '已切回另一个模板');
  await page.locator('#importFile').setInputFiles(exportPath);
  await page.waitForTimeout(600);
  const st6 = await savedState(page);
  assert(st6.meta.title === '青川市' && st6.councils.length === 2 && st6.runtime.term === 0, '导入蓝图后恢复制度并从第 0 届开始');
  assert((await page.locator('#statusTitle').innerText()) === '青川市', '导入后顶栏标题更新');

  console.log('G. 空白模板 + 添加积木');
  await page.locator('[data-template="blank"]').click();
  await page.waitForTimeout(400);
  assert(await page.locator('.node').count() === 0, '空白模板没有积木');
  assert(await page.locator('#emptyState').isVisible(), '显示空画布引导');
  await page.locator('#emptyState [data-add="district"]').click();
  await page.waitForTimeout(350);
  assert(await page.locator('.node.district').count() === 1, '空画布上可添加第一个选区');
  await page.locator('#palette [data-add="council"]').click();
  await page.waitForTimeout(350);
  assert(await page.locator('.node.council').count() === 1, '可继续添加议会');
  await dragPort(page, '.node.district .port.out', '.node.council');
  assert((await savedState(page)).links.length === 1, '空白模板里也能拖线连接');
  await page.screenshot({ path: path.join(OUT, '10-blank-built.png') });

  console.log('H. 效力规则「地方优先」：上级法案在已有地方现行法的辖区只部分生效');
  const scenario = presets.qingchuan();
  sim.initRuntime(scenario);
  scenario.meta.effectRule = 'local';
  scenario.councils[0].issues = ['i_spend'];
  scenario.councils.push({
    id: 'c_local', name: '松岭区议会', x: 70, y: 330, seats: 5, method: 'pr_national',
    thresholdPct: 0, voteRule: 'simple', issues: ['i_spend']
  });
  scenario.links.push({ id: 'l_local', from: 'd_pine', to: 'c_local' });
  delete scenario.runtime;
  const effectBlueprint = path.join(os.tmpdir(), 'constitution-workshop-effect-blueprint.json');
  fs.writeFileSync(effectBlueprint, JSON.stringify({ format: 'constitution-workshop-blueprint', version: 1, state: scenario }), 'utf8');
  await page.locator('#importFile').setInputFiles(effectBlueprint);
  await page.waitForTimeout(650);
  fs.rmSync(effectBlueprint, { force: true });
  assert((await savedState(page)).meta.effectRule === 'local', '导入蓝图保留「地方优先」效力规则');
  await page.locator('#runTermBtn').click();
  await page.waitForTimeout(750);
  assert((await page.locator('.report-sub').innerText()).includes('地方优先'), '报告页标明本届适用的效力规则');
  const effectNote = page.locator('.effect-note');
  assert(await effectNote.count() === 1, '被地方优先挡住的市议会法案显示“部分生效”说明');
  assert((await effectNote.innerText()).includes('松岭区'), '部分生效说明点名松岭区');
  const stEffect = await savedState(page);
  assert(stEffect.runtime.policies.d_pine.i_spend === 1
    && stEffect.runtime.policies.d_port.i_spend === 1
    && stEffect.runtime.policies.d_lake.i_spend === 1, '地方优先：松岭区由地方法控制为 1，其余两区由市法控制为 1');
  assert(stEffect.runtime.layers.c_city.i_spend.values.d_pine === 2, '市议会仍保有自己的层级刻度，只是在松岭区不生效');
  await page.screenshot({ path: path.join(OUT, '16-effect-local.png') });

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
