'use strict';

/*
 * v0.13 中央行政机关浏览器测试：
 * 设置开关、政体/周期/部门编辑 → 运行一届 → 政府卡、效率与内阁满意度；
 * 英文政府卡/设置无残留中文；切到议会制后政府首脑随议会。
 */
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright-core');

const EDGE = process.env.EDGE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = process.env.CW_URL || 'http://127.0.0.1:4318/dist/index.html';
const OUT = path.resolve(process.env.CW_SHOTS || path.join(__dirname, '..', 'shots'));
const assert = (cond, msg, value) => {
  if (!cond) throw new Error('ASSERT: ' + msg + (value !== undefined ? ' | got: ' + JSON.stringify(value) : ''));
  console.log('  ✔ ' + msg);
};
const getSaved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('constitution-workshop-v1') || 'null'));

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

async function setField(page, selector, value) {
  const loc = page.locator(selector);
  await loc.fill(String(value));
  await loc.blur();
  await page.waitForTimeout(450);
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1100 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(`PAGEERROR ${err.message}`));
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`CONSOLE ${msg.text()}`); });
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForTimeout(800);

  console.log('1) 用左侧可见积木块启用中央行政机关；专属行政机关页签与设置');
  assert(await page.locator('.executive-block').count() === 1, '左侧积木盒出现独立的「中央行政机关」积木块');
  assert(await page.locator('.side-tab[data-tab="executive"]').count() === 1, '侧栏有专属「行政机关」页签');
  const paletteCopy = await page.locator('.executive-block').innerText();
  assert(paletteCopy.includes('中央行政机关') && paletteCopy.includes('组阁'), '积木块直接标明行政/组阁用途', paletteCopy);
  await page.locator('.side-tab[data-tab="society"]').click();
  await page.waitForTimeout(250);
  assert(await page.locator('#f-exec-enabled').count() === 1, '社会设定有中央行政机关开关');
  assert(!(await page.locator('#f-exec-enabled').isChecked()), '默认关闭，不影响旧规则');
  await page.locator('.executive-block').click();
  await page.waitForTimeout(700);
  assert(await page.locator('.side-tab[data-tab="executive"]').getAttribute('aria-selected') === 'true', '点击行政积木块后直接进入「行政机关」页签');
  assert((await page.locator('#panel').innerText()).includes('行政机关的独立工作台'), '行政机关页签显示专属工作台说明');
  assert(await page.locator('#f-exec-enabled').isChecked(), '积木块点击后自动启用，可继续编辑设置');
  assert(await page.locator('.executive-node').count() === 1, '启用后画布出现真正的行政机关节点');
  const nodeCopy = await page.locator('.executive-node').innerText();
  assert(nodeCopy.includes('行政权') && nodeCopy.includes('尚未组阁') && nodeCopy.includes('执政效率'), '行政节点是实时摘要而非死方块', nodeCopy);
  const beforeDragBox = await page.locator('.executive-node').boundingBox();
  const dragBeforePos = (await getSaved(page)).executiveNodePos;
  await page.mouse.move(beforeDragBox.x + beforeDragBox.width / 2, beforeDragBox.y + beforeDragBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(beforeDragBox.x + beforeDragBox.width / 2 + 70, beforeDragBox.y + beforeDragBox.height / 2 + 45, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(350);
  let afterDragSaved = await getSaved(page);
  const dragAfterPos = afterDragSaved.executiveNodePos;
  assert(dragAfterPos.x >= dragBeforePos.x + 35 && dragAfterPos.y >= dragBeforePos.y + 20, '行政节点可以用指针拖拽移动，位置写入 UI 存档', { dragBeforePos, dragAfterPos });
  const afterDragBox = await page.locator('.executive-node').boundingBox();
  assert(afterDragBox.x > beforeDragBox.x + 25 && afterDragBox.y > beforeDragBox.y + 15, '鼠标拖动后节点在画布上真实移动');
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(800);
  assert(await page.locator('.executive-node').count() === 1, '刷新后已启用的行政节点仍然在画布上');
  const reloadedPos = (await getSaved(page)).executiveNodePos;
  assert(reloadedPos.x === dragAfterPos.x && reloadedPos.y === dragAfterPos.y, '刷新后行政节点仍在拖拽后的位置');
  await page.locator('.side-tab[data-tab="society"]').click();
  await page.waitForTimeout(250);
  await page.locator('.executive-node').click();
  await page.waitForTimeout(300);
  assert(await page.locator('.side-tab[data-tab="executive"]').getAttribute('aria-selected') === 'true', '点击画布上的行政节点可回到行政机关页签');
  await page.locator('.side-tab[data-tab="society"]').click();
  await page.waitForTimeout(250);
  let saved = await getSaved(page);
  let ex = saved.state.executive;
  assert(ex && ex.enabled === true, '勾选后写入 state.executive.enabled=true');
  assert(ex.regime === 'presidential' && ex.presidentElection === 'direct' && ex.directRule === 'plurality', '默认总统制 + 直选相对多数');
  assert(ex.cycleTerms === 1 && ex.departments.length === 6, '默认周期1届、六个部门', ex.departments.length);
  assert(await page.locator('#f-exec-regime').inputValue() === 'presidential', '政体选择框显示总统制');
  assert(await page.locator('#f-exec-model').inputValue() === 'president_is_head', '默认总统兼任政府首脑');
  assert(await page.locator('#f-exec-cycle').getAttribute('min') === '1' && await page.locator('#f-exec-cycle').getAttribute('max') === '10', '周期输入限制 1–10');
  assert((await page.locator('.dept-row').count()) === 6, '界面显示六个部门行');
  assert((await page.locator('#f-meta-budget-proposer option[value="executive"]').count()) === 1, '预算提案者出现“内阁/行政机关”选项');
  assert((await page.locator('body').innerText()).includes('玩家只当规则制定者'), '界面说明玩家不能手动发起/点名');

  console.log('2) 改名、添加部门、改主管议题；载入当前回合后部长随席位分配');
  await setField(page, '#f-exec-gov-name', '国务院');
  saved = await getSaved(page);
  assert(saved.state.executive.governmentName === '国务院', '政府机关名称可改：国务院');
  const beforeCount = saved.state.executive.departments.length;
  await page.locator('[data-action="add-department"]').click();
  await page.waitForTimeout(500);
  saved = await getSaved(page);
  assert(saved.state.executive.departments.length === beforeCount + 1, '可以自由增设部门');
  const rows = page.locator('.dept-row');
  const lastRow = rows.nth((await rows.count()) - 1);
  const lastId = await lastRow.getAttribute('data-dept');
  await lastRow.locator('[data-field="name"]').fill('数字经济部');
  await lastRow.locator('[data-field="name"]').blur();
  await page.waitForTimeout(450);
  const lastRow2 = page.locator(`.dept-row[data-dept="${lastId}"]`);
  await lastRow2.locator('[data-field="portfolioIssueId"]').selectOption('i_eco');
  await page.waitForTimeout(500);
  saved = await getSaved(page);
  const added = saved.state.executive.departments.find((d) => d.id === lastId);
  assert(added && added.name === '数字经济部' && added.portfolioIssueId === 'i_eco', '部门名称与主管议题可编辑', added);

  await page.locator('#runTermBtn').click();
  await page.waitForTimeout(1100);
  saved = await getSaved(page);
  let report = saved.state.runtime.history[0];
  let g = report.government;
  assert(g && g.regime === 'presidential', '第1届报告含 government 字段');
  assert(g.name === '国务院', '报告里的政府机关使用自定义名称');
  assert(g.departments.length === 7, '报告按7个部门组阁');
  assert(g.departments.every((d) => d.ministerPartyId), '每个部门都绑定部长所属党');
  assert(g.headPartyId === 'p_stone' && g.presidentPartyId === 'p_stone', '默认直选相对多数：磐石党总统兼任政府首脑', g.headPartyId);
  assert(g.cabinetMemberIds.join(',') === 'p_stone', '议会联盟不在总统府名单内时，内阁只来自政府首脑所属党团', g.cabinetMemberIds);
  assert(g.approvalHistory.length === 1 && g.approval === 47.7, '独立内阁满意度：新政府50起，按政府法案失败与民意回应更新为47.7', g.approval);
  assert(g.efficiency.score === 0 && g.efficiency.submitted === 1, '政府执政效率：政府法案被否决 0/1=0');
  assert(report.bills.some((b) => b.governmentBill && b.governmentDepartmentName), '政府法案标记 governmentBill 与主管部门');

  const card = await page.locator('.government-card').innerText();
  assert(card.includes('国务院') && card.includes('总统制'), '观察台政府卡显示机关名与政体', card.slice(0, 120));
  assert(card.includes('国家元首') && card.includes('政府首脑') && card.includes('磐石党'), '政府卡显示国家元首/政府首脑/执政党');
  assert(card.includes('政府执政效率') && card.includes('政府民意支持度') && card.includes('独立内阁满意度指数'), '政府卡显示两个新指标');
  assert(card.includes('0/100') && card.includes('47.7/100'), '政府卡显示效率0与满意度47.7', card.slice(0, 300));
  const liveNode = await page.locator('.executive-node').innerText();
  assert(liveNode.includes('国务院') && liveNode.includes('执政效率') && liveNode.includes('0') && liveNode.includes('47.7'), '行政节点随推演显示最新政府名称、效率与满意度', liveNode);
  await page.locator('.gov-details summary').click();
  await page.waitForTimeout(150);
  const deptText = await page.locator('.gov-dept-table').innerText();
  assert(deptText.includes('数字经济部') && deptText.includes('生态保护'), '展开政府卡可见新增部门与主管议题');
  assert((await page.locator('.gov-dept-table tbody tr').count()) === 7, '部门表显示7行');
  await page.screenshot({ path: path.join(OUT, '65-government-card.png') });
  await page.locator('.side-tab[data-tab="executive"]').click();
  await page.waitForTimeout(350);
  assert(await page.locator('.side-tab[data-tab="executive"]').getAttribute('aria-selected') === 'true', '「行政机关」页签可独立打开');
  assert((await page.locator('#panel .government-card').innerText()).includes('国务院'), '专属行政页签也显示最新政府卡与当前政府名称');

  console.log('3) 切英文：设置与政府卡直接双语，无残留中文');
  await toggleLanguage(page);
  assert(await page.locator('html').getAttribute('lang') === 'en', '切换英文');
  const enCard = await page.locator('.government-card').innerText();
  assert(enCard.includes('THE EXECUTIVE') && enCard.includes('GOVERNMENT EFFICIENCY') && enCard.includes('GOVERNMENT APPROVAL'), '英文政府卡标题/指标');
  assert(enCard.includes('State Council') && enCard.includes('President'), '英文自定义机关名与头衔通过字典显示');
  let left = await chineseLeftovers(page);
  assert(left.length === 0, '英文政府报告无残留中文' + (left.length ? ' -> ' + left.slice(0, 4).join(' || ') : ''));
  await page.locator('.gov-details summary').click();
  await page.waitForTimeout(150);
  assert((await page.locator('.gov-dept-table').innerText()).includes('Ministry of Digital Economy'), '英文自定义部门名通过字典显示');
  await page.screenshot({ path: path.join(OUT, '65-government-card-en.png') });
  await page.locator('.side-tab[data-tab="society"]').click();
  await page.waitForTimeout(300);
  left = await chineseLeftovers(page);
  assert(left.length === 0, '英文行政设置面板无残留中文' + (left.length ? ' -> ' + left.slice(0, 4).join(' || ') : ''));
  await toggleLanguage(page);

  console.log('4) 改为议会制并设两届周期：政府每届随议会，礼仪性元首按周期');
  await page.locator('.side-tab[data-tab="society"]').click();
  await page.waitForTimeout(250);
  await page.locator('#f-exec-regime').selectOption('parliamentary');
  await page.waitForTimeout(550);
  saved = await getSaved(page);
  assert(saved.state.executive.regime === 'parliamentary' && saved.state.runtime.term === 0, '政体切换成功并重置推演');
  assert(await page.locator('#f-exec-hos-chamber').count() === 1 && await page.locator('#f-exec-responsible-chamber').count() === 1, '议会制出现元首选举院/政府责任院选择');
  assert(await page.locator('#f-exec-model').count() === 0, '议会制不再显示总统制结构选项');
  await page.locator('#f-exec-cycle').fill('2');
  await page.locator('#f-exec-cycle').blur();
  await page.waitForTimeout(550);
  saved = await getSaved(page);
  assert(saved.state.executive.cycleTerms === 2, '改选周期设为2届');
  await page.locator('#runTermBtn').click();
  await page.waitForTimeout(1100);
  saved = await getSaved(page);
  report = saved.state.runtime.history[0];
  g = report.government;
  assert(g.regime === 'parliamentary' && g.headPartyId === 'p_dawn' && g.cabinetMemberIds.join(',') === 'p_dawn,p_moss', '议会制：责任院最大党团/联盟党首担任政府首脑');
  assert(g.headOfState.partyId === 'p_dawn' && g.headOfState.nextElectionTerm === 3, '礼仪性元首由议会选出，N=2 任期到第3届');
  assert(g.elections.headOfState && g.elections.headOfState.winnerPartyId === 'p_dawn', '报告记录议会选举元首');
  assert(g.departments.filter((d) => d.ministerPartyId === 'p_dawn').length >= 1 && g.departments.filter((d) => d.ministerPartyId === 'p_moss').length >= 1, '执政联盟每党至少1个部门');
  const pCard = await page.locator('.government-card').innerText();
  assert(pCard.includes('议会制') && pCard.includes('国务院') && pCard.includes('总理'), '议会制政府卡显示礼仪性元首与总理');
  await page.screenshot({ path: path.join(OUT, '65-parliament-government.png') });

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
