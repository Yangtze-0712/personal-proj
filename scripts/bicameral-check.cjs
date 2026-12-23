'use strict';

/*
 * 两院制浏览器测试：国家议会、议院改名、手动接线、两院程序、地方一院制升格。
 * 需先启动 scripts/serve.mjs。用法：node scripts/bicameral-check.cjs
 */
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright-core');

const EDGE = process.env.EDGE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = process.env.CW_URL || 'http://127.0.0.1:4318/dist/index.html';
const OUT = path.resolve(process.env.CW_SHOTS || path.join(__dirname, '..', 'shots'));
const assert = (c, m) => { if (!c) throw new Error('ASSERT: ' + m); console.log('  ✔ ' + m); };
const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('constitution-workshop-v1') || 'null'));

async function dragPortTo(page, fromSelector, targetBox, yFraction = 0.5) {
  const from = await page.locator(fromSelector).boundingBox();
  if (!from || !targetBox) throw new Error('drag: missing geometry ' + fromSelector);
  const sx = from.x + from.width / 2, sy = from.y + from.height / 2;
  const tx = targetBox.x + targetBox.width / 2, ty = targetBox.y + targetBox.height * yFraction;
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  await page.mouse.move(sx + 5, sy - 8, { steps: 4 });
  await page.mouse.move((sx + tx) / 2, (sy + ty) / 2, { steps: 10 });
  await page.mouse.move(tx, ty, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(450);
}

async function rename(page, selector, value) {
  const input = page.locator(selector);
  await input.fill(value);
  await input.blur();
  await page.waitForTimeout(300);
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

  console.log('1) 载入「双河联邦」：国家议会，两院各自选举');
  assert(await page.locator('.template-btn').count() === 4, '积木盒有 4 个实验预设');
  await page.locator('[data-template="shuanghe"]').click();
  await page.waitForTimeout(1000);
  assert(await page.locator('.node.bicameral').count() === 1, '画布上出现 1 个两院制国家议会');
  assert(await page.locator('.node.bicameral .chamber-col').count() === 2, '卡片里有下院、上院两个议院栏');
  assert((await page.locator('.node.bicameral').innerText()).includes('国家议会'), '卡片徽章标明“国家议会”');
  assert((await page.locator('.node.bicameral').innerText()).includes('众议院')
    && (await page.locator('.node.bicameral').innerText()).includes('参议院'), '两个议院显示各自名称');
  assert(await page.locator('.edge-path').count() === 6, '两院各有 3 条选举连线');
  assert(await page.locator('#validationBanner').isHidden(), '预设两院制度通过体检');
  await page.screenshot({ path: path.join(OUT, '18-bicameral-preset.png') });

  console.log('2) 议院和机关名称可自由修改');
  await page.locator('.node.bicameral .bicameral-head').click();
  await page.waitForTimeout(300);
  assert(await page.locator('#f-body-name').inputValue() === '双河联邦国会', '机关检查器显示机关名称');
  assert(await page.locator('#f-body-lower-name').inputValue() === '众议院', '机关检查器可改下院名称');
  assert(await page.locator('#f-body-upper-name').inputValue() === '参议院', '机关检查器可改上院名称');
  assert(await page.locator('#f-body-deadlock').inputValue() === 'lowerOverride', '双河联邦预设使用“下院 2/3 可推翻”');
  await rename(page, '#f-body-name', '双河联邦议会');
  await rename(page, '#f-body-lower-name', '下议院');
  await rename(page, '#f-body-upper-name', '上议院');
  let st = await saved(page);
  assert(st.state.bicameralBodies[0].name === '双河联邦议会', '机关名称已保存');
  assert(st.state.councils.find((c) => c.id === 'sh_lower').name === '下议院', '下院名称可改为“下议院”');
  assert(st.state.councils.find((c) => c.id === 'sh_upper').name === '上议院', '上院名称可改为“上议院”');
  assert((await page.locator('.node.bicameral').innerText()).includes('下议院')
    && (await page.locator('.node.bicameral').innerText()).includes('上议院'), '改名立即同步到画布');
  await page.screenshot({ path: path.join(OUT, '20-body-inspector.png') });

  // 再用议院检查器本身改一次名字，验证两个入口都能改。
  await page.locator('.chamber-col[data-chamber-id="sh_upper"]').click();
  await page.waitForTimeout(300);
  assert(await page.locator('#f-council-name').inputValue() === '上议院', '点击上院栏显示议院检查器');
  await rename(page, '#f-council-name', '参议院');
  assert((await saved(page)).state.councils.find((c) => c.id === 'sh_upper').name === '参议院', '议院检查器里改名为“参议院”也生效');

  console.log('3) 推演：两院都通过才成法，上院阶段单独显示');
  await page.locator('#runTermBtn').click();
  await page.waitForTimeout(2000);
  assert((await page.locator('.report-title').innerText()).includes('第 1 届'), '产出第 1 届报告');
  assert(await page.locator('.bicameral-election-group').count() === 1, '两院选举结果归为一组');
  assert(await page.locator('.bicameral-election-group .election-card').count() === 2, '组内有下院、上院两张选举结果');
  assert(await page.locator('.bicameral-bill').count() === 3, '三张国家法案卡都显示两院阶段');
  assert(await page.locator('.bicameral-stage').count() === 5, '两院通过的法案有两阶段，下院否决的只有一阶段');
  assert(await page.locator('.stage-skip').count() === 1, '下院否决的法案注明未送交上院');
  const billTexts = (await page.locator('.bicameral-bill').allInnerTexts()).join(' ');
  assert(billTexts.includes('下议院') && billTexts.includes('参议院'), '法案阶段使用修改后的议院名称');
  st = await saved(page);
  assert(st.state.runtime.laws === undefined && st.state.runtime.history[0].laws.length === 2, '第 1 届两院共成法 2 部');
  assert(st.state.runtime.layers.sh_congress, '法律层记在整个双河联邦国会（机关 id）名下');
  assert(!st.state.runtime.layers.sh_lower && !st.state.runtime.layers.sh_upper, '单个议院不单独占有法律层');
  assert(st.state.runtime.policies.d_pine.i_spend === 1, '两院通过的法律改变了全辖区有效刻度');
  await page.screenshot({ path: path.join(OUT, '19-bicameral-report.png') });
  await page.evaluate(() => { document.querySelector('#panelScroll').scrollTop = 900; });
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(OUT, '21-bicameral-bills.png') });

  console.log('4) 刷新后两院名称、规则与推演结果保留');
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(1000);
  assert((await page.locator('#statusTitle').innerText()) === '双河联邦', '刷新后重开同一制度');
  assert(await page.locator('.node.bicameral').count() === 1, '刷新后两院制机关仍是一块国家议会积木');
  assert((await page.locator('.node.bicameral').innerText()).includes('下议院')
    && (await page.locator('.node.bicameral').innerText()).includes('参议院'), '刷新后自定义议院名保留');
  assert((await page.locator('.report-title').innerText()).includes('第 1 届'), '刷新后仍能看到第 1 届报告');

  console.log('5) 把地方一院制议事机构“改为两院制”');
  await page.locator('[data-template="qingchuan"]').click();
  await page.waitForTimeout(600);
  await page.locator('.node.council').click({ position: { x: 60, y: 28 } });
  await page.waitForTimeout(300);
  assert(await page.locator('[data-action="make-bicameral"]').count() === 1, '单院议事机构检查器里有“改为两院制”按钮');
  await page.locator('[data-action="make-bicameral"]').click();
  await page.waitForTimeout(900);
  assert(await page.locator('.node.bicameral').count() === 1 && await page.locator('.node.council').count() === 0, '地方议会积木变成两院制卡片');
  assert((await page.locator('.node.bicameral .type-badge').innerText()).includes('两院制议事机构'), '地方版本标明“两院制议事机构”而非国家议会');
  assert((await page.locator('.node.bicameral').innerText()).includes('青川市议会')
    && (await page.locator('.node.bicameral').innerText()).includes('下议院')
    && (await page.locator('.node.bicameral').innerText()).includes('上议院'), '机关保留原名，原机构成为下议院并新增上议院');
  assert(await page.locator('.node.bicameral .chamber-col').count() === 2, '地方两院制卡片有两个议院栏');
  st = await saved(page);
  const localBody = st.state.bicameralBodies[0];
  assert(localBody.kind === 'local' && localBody.name === '青川市议会', '数据里登记为地方两院制机关，名称沿用原议会名');
  assert(st.state.links.filter((l) => l.to === localBody.upperId).length === 3, '上院自动复制了下院的全部 3 条来源连线');
  assert(await page.locator('#validationBanner').isHidden(), '升格后无需手动补线，制度体检直接通过');
  assert(await page.locator('#f-body-lower-name').inputValue() === '下议院', '升格后默认下院名为“下议院”');
  await rename(page, '#f-body-upper-name', '参议院');
  await page.screenshot({ path: path.join(OUT, '22-local-bicameral.png') });
  await page.locator('#runTermBtn').click();
  await page.waitForTimeout(1800);
  st = await saved(page);
  assert(st.state.bicameralBodies.length === 1 && st.state.bicameralBodies[0].kind === 'local', '推演后仍是地方两院制机关');
  assert(st.state.runtime.history[0].bills.some((b) => b.bicameralId === localBody.id && b.passed), '地方两院制机关在第 1 届产生成法');
  assert(st.state.runtime.layers[localBody.id], '地方两院制机关的法律层按机关 id 记录');
  assert(await page.locator('.bicameral-bill').count() >= 1, '观察台用两院阶段卡显示地方两院制法案');
  await page.screenshot({ path: path.join(OUT, '23-local-bicameral-report.png') });

  console.log('6) 空白画布：添加两院制国家议会，手动分别给两院接线');
  await page.locator('[data-template="blank"]').click();
  await page.waitForTimeout(450);
  await page.locator('#emptyState [data-add="district"]').click();
  await page.waitForTimeout(450);
  await page.locator('#palette [data-add="national"]').click();
  await page.waitForTimeout(250);
  assert(await page.locator('.national-chooser-modal').count() === 1, '点「国家议会」积木打开一院制/两院制选择框');
  assert(await page.locator('.national-choice').count() === 2, '选择框提供一院制与两院制两个选项');
  await page.locator('.national-choice[data-kind="bicameral"]').click();
  await page.waitForTimeout(650);
  assert(await page.locator('.node.bicameral.national').count() === 1, '积木盒可以添加独立的“国家议会”积木');
  assert((await page.locator('.node.bicameral .type-badge').innerText()).includes('国家议会'), '新积木徽章是“国家议会”');
  assert((await page.locator('#validationBanner').innerText()).includes('下议院'), '新国家议会提示下议院还没有选民来源');
  assert((await page.locator('.node.bicameral').innerText()).includes('上议院'), '默认两个议院名为下议院、上议院');
  await dragPortTo(page, '.node.district .port.out', await page.locator('.chamber-col[data-chamber-id]').nth(0).boundingBox(), 0.55);
  let stBlank = await saved(page);
  let bBlank = stBlank.state.bicameralBodies[0];
  assert(stBlank.state.links.some((l) => l.to === bBlank.lowerId), '从选区拖线到下议院栏成功');
  await dragPortTo(page, '.node.district .port.out', await page.locator('.chamber-col[data-chamber-id]').nth(1).boundingBox(), 0.55);
  stBlank = await saved(page);
  bBlank = stBlank.state.bicameralBodies[0];
  assert(stBlank.state.links.some((l) => l.to === bBlank.upperId), '从选区拖线到上议院栏成功');
  assert(await page.locator('#validationBanner').isHidden(), '两院都接上同一选区后体检通过');
  await page.screenshot({ path: path.join(OUT, '24-blank-bicameral-built.png') });
  await page.locator('#runTermBtn').click();
  await page.waitForTimeout(1700);
  assert(await page.locator('.bicameral-bill').count() >= 1, '手动搭建的两院制国家议会可以推演');
  await page.screenshot({ path: path.join(OUT, '25-blank-bicameral-report.png') });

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
