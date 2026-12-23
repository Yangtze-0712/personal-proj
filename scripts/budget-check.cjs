'use strict';

/*
 * v0.10 浏览器测试：国家级年度预算、最大党团/财政委员会提案、预算通过、
 * 预算失败后果、两届连续失败后的解散重选，以及自动党派联盟在预算上的党鞭。
 */
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright-core');

const EDGE = process.env.EDGE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = process.env.CW_URL || 'http://127.0.0.1:4318/dist/index.html';
const OUT = path.resolve(process.env.CW_SHOTS || path.join(__dirname, '..', 'shots'));
const assert = (cond, msg) => { if (!cond) throw new Error('ASSERT: ' + msg); console.log('  ✔ ' + msg); };
const getSaved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('constitution-workshop-v1') || 'null'));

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

async function runTerms(page, n) {
  for (let i = 0; i < n; i++) {
    await page.locator('#runTermBtn').click();
    await page.waitForTimeout(950);
  }
}

async function loadSkewedState(page) {
  await page.evaluate(() => {
    const s = window.PolityPresets.hekou();
    s.meta.budgetEnabled = true;
    s.meta.budgetProposer = 'party';
    for (const d of s.districts) {
      const raw = {};
      for (const id of Object.keys(d.support)) raw[id] = d.support[id] * (id === 'p_stone' ? 1.25 : 1);
      d.support = window.PolitySim.normalizeToHundred(raw, Object.keys(raw));
    }
    s.baselineSupport = Object.fromEntries(s.districts.map((d) => [d.id, { ...d.support }]));
    window.PolitySim.initRuntime(s);
    localStorage.setItem('constitution-workshop-v1', JSON.stringify({
      v: 1, templateId: null, tab: 'observe', observeTerm: null, state: s
    }));
  });
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(850);
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(`PAGEERROR ${err.message}`));
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`CONSOLE ${msg.text()}`); });
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForTimeout(800);

  console.log('1) 默认关闭：推演一届没有预算卡，经典结果不变');
  assert((await page.locator('#f-meta-budget').count()) === 0, '初始页面不在社会设定，预算控件尚未渲染');
  await runTerms(page, 1);
  assert(await page.locator('.budget-card').count() === 0, '默认不显示国家预算卡');
  let saved = await getSaved(page);
  assert(saved.state.runtime.history[0].budget === null && saved.state.meta.budgetEnabled === false, '默认 budgetEnabled=false，report.budget=null');
  assert(saved.state.runtime.trust === 56.6, '没有预算的默认信任仍是 56.6');

  console.log('2) 最大党团提出：启明党提出 133，紧凑两党联盟党鞭让预算通过');
  await page.locator('[data-template="hekou"]').click();
  await page.waitForTimeout(400);
  await page.locator('.side-tab[data-tab="society"]').click();
  await page.waitForTimeout(350);
  assert(await page.locator('#f-meta-budget').count() === 1, '社会设定有国家预算开关');
  assert(!(await page.locator('#f-meta-budget').isChecked()), '预算开关默认未勾选');
  assert((await page.locator('#f-meta-budget-proposer').inputValue()) === 'party', '默认由最大党团提出');
  assert(await page.locator('.coalition-entry').count() === 1, '社会设定显示自动生成的党派联盟');
  const entryText = await page.locator('.coalition-entry').first().innerText();
  assert(entryText.includes('启明党 + 青岚党'), '相近两党结为联盟');
  assert(!entryText.includes('新声党'), '新声党与青岚党距离 1.5 >1，不被桥接进大帐篷');
  await page.locator('#f-meta-budget').check();
  await page.waitForTimeout(500);
  saved = await getSaved(page);
  assert(saved.state.meta.budgetEnabled === true && saved.state.runtime.term === 0, '开启预算并重置到第 0 届');
  assert((await page.locator('#toast').innerText()).includes('已开启国家预算'), '显示开启提示');
  await runTerms(page, 1);
  saved = await getSaved(page);
  let budget = saved.state.runtime.history[0].budget;
  assert(budget.status === 'passed' && budget.proposerMode === 'party', '最大党团提案通过');
  assert(budget.revenue === 115 && budget.step === 9, '财政收入 115，每点立场预算差 9');
  assert(budget.proposedSpending === 133 && budget.statusQuo === 115 && budget.spendingAfter === 133, '最大党团启明党的理想预算 133');
  assert(budget.largestPartyId === 'p_dawn' && budget.debtAfter === 18 && budget.balance === 18, '最大党团是启明党；赤字 18 记入债务');
  assert(budget.stages.length === 1 && budget.stages[0].tally.yes === 25 && budget.stages[0].tally.no === 14 && budget.stages[0].tally.abstain === 2, '赞成 25 / 反对 14 / 弃权 2，过门槛 21');
  assert(budget.coalition.memberIds.join(',') === 'p_dawn,p_moss', '联盟只包含启明党、青岚党；不拉入新声党形成大帐篷');
  assert(budget.stages[0].byParty.p_moss.vote === 'yes' && budget.stages[0].byParty.p_moss.whipped === true, '青岚党因联盟党鞭改投赞成');
  assert(budget.stages[0].byParty.p_voice.vote === 'abstain' && budget.stages[0].byParty.p_voice.whipped === false, '新声党不在联盟内，不被党鞭强制改票');
  assert(saved.state.runtime.history[0].trust.budgetBonus === 0.8, '预算通过给信任 +0.8');
  let trustText = await page.locator('.trust-card').innerText();
  assert(trustText.includes('预算通过') && trustText.includes('+0.8'), '信任卡列出预算通过 +0.8');
  const passText = await page.locator('.budget-card').innerText();
  assert(passText.includes('国家预算') && passText.includes('财政收入') && passText.includes('拟议支出') && passText.includes('115') && passText.includes('133'), '预算卡展示收入/拟议支出');
  assert(passText.includes('最大党团 · 启明党') && passText.includes('联盟纪律') && passText.includes('25 席'), '预算卡说明提案者与紧凑联盟党鞭');
  assert(passText.includes('赞成 25 · 反对 14 · 弃权 2') && passText.includes('预算通过'), '预算卡展示票数与通过结果');
  const coalitionText = await page.locator('.coalition-card').innerText();
  assert(coalitionText.includes('党派联盟') && coalitionText.includes('启明党 + 青岚党 · 25 席'), '观察台显示紧凑党派联盟与席位');
  assert(!coalitionText.includes('新声党'), '观察台联盟卡也不包含新声党');
  await page.locator('.budget-vote-details summary').click();
  await page.waitForTimeout(120);
  assert((await page.locator('.budget-vote-details').innerText()).includes('联盟纪律') || (await page.locator('.budget-vote-list').innerText()).includes('青岚党'), '展开可见党团投票');
  await page.screenshot({ path: path.join(OUT, '56-budget-card.png') });

  console.log('3) 英文预算卡与联盟卡无残留中文');
  await toggleLanguage(page);
  assert(await page.locator('html').getAttribute('lang') === 'en', '切换到英文');
  const enBudget = await page.locator('.budget-card').innerText();
  assert(enBudget.includes('NATIONAL BUDGET') && enBudget.includes('PASSED'), '英文预算卡标题/状态');
  assert(enBudget.includes('Revenue') && enBudget.includes('Proposed spending') && enBudget.includes('Largest party group'), '英文预算字段与提案者');
  assert(enBudget.includes('Coalition whip') && enBudget.includes('Budget passed'), '英文联盟党鞭与通过说明');
  assert((await page.locator('.coalition-card').innerText()).includes('PARTY ALLIANCES'), '英文党派联盟卡');
  let enLeft = await chineseLeftovers(page);
  assert(enLeft.length === 0, '英文预算通过报告无残留中文' + (enLeft.length ? ' -> ' + enLeft.slice(0, 6).join(' || ') : ''));
  await page.screenshot({ path: path.join(OUT, '56-budget-card-en.png') });
  await toggleLanguage(page);
  assert(await page.locator('html').getAttribute('lang') === 'zh-CN', '切回中文');

  console.log('4) 财政委员会提出：席位加权折中 118，无联盟党鞭');
  await page.locator('.side-tab[data-tab="society"]').click();
  await page.waitForTimeout(300);
  await page.locator('#f-meta-budget-proposer').selectOption('committee');
  await page.waitForTimeout(500);
  saved = await getSaved(page);
  assert(saved.state.meta.budgetProposer === 'committee' && saved.state.runtime.term === 0, '切换提案者后保存并重置');
  await runTerms(page, 1);
  saved = await getSaved(page);
  budget = saved.state.runtime.history[0].budget;
  assert(budget.status === 'passed' && budget.proposerMode === 'committee', '财政委员会提案通过');
  assert(budget.proposedSpending === 118 && budget.committeeAmount === 118, '席位加权折中预算为 118');
  assert(budget.coalition === null && budget.coalitionWhip.length === 0, '财政委员会没有执政联盟党鞭');
  assert(Object.values(budget.stages[0].byParty).every((v) => v.whipped === false), '没有党团被联盟纪律强制改成赞成');
  assert(budget.debtAfter === 3 && saved.state.runtime.history[0].trust.budgetBonus === 0.8, '赤字 3、预算通过仍 +0.8 信任');
  const committeeText = await page.locator('.budget-card').innerText();
  assert(committeeText.includes('财政委员会 · 席位加权折中') && committeeText.includes('118'), '预算卡写明财政委员会与折中数');
  assert(await page.locator('.budget-coalition').count() === 0, '委员会预算不显示联盟纪律');
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForTimeout(200);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), '1280 宽度下预算卡无页面横向溢出');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(OUT, '57-budget-committee.png') });

  console.log('5) 最大党团第二次预算被否决：削支出、扣支持率 3 点、信任 −4');
  await page.locator('[data-template="hekou"]').click();
  await page.waitForTimeout(400);
  await page.locator('.side-tab[data-tab="society"]').click();
  await page.waitForTimeout(350);
  assert(!(await page.locator('#f-meta-budget').isChecked()), '重载预设后预算回到默认关闭');
  await page.locator('#f-meta-budget').check();
  await page.waitForTimeout(450);
  await runTerms(page, 2);
  saved = await getSaved(page);
  const failReport = saved.state.runtime.history[1];
  budget = failReport.budget;
  assert(budget.status === 'failed' && budget.failureStreak === 1 && budget.dissolved === false, '第 2 届预算失败，连续 1 届，未解散');
  assert(budget.proposedSpending === 97 && budget.statusQuo === 133 && budget.spendingAfter === 120, '反对最大党团的 97；上届上限 133 自动降到 120');
  assert(budget.supportHit.partyId === 'p_stone' && budget.supportHit.points === 3, '最大党团磐石党被扣 3 点支持率');
  assert(budget.policyCut.affected === 3, '三个选区的公共支出刻度都降 1');
  assert(budget.trustDelta === -4 && failReport.trust.budgetBonus === -4, '预算失败使信任 −4');
  assert(saved.state.runtime.fiscal.failureStreak === 1, '连续失败计数写入 runtime.fiscal');
  const failSupport = failReport.budgetSupportChanges;
  assert(Object.values(failSupport).some((m) => m.p_stone === -3), '支持率惩罚单独记入 budgetSupportChanges');
  const failText = await page.locator('.budget-card').innerText();
  assert(failText.includes('预算未过') && failText.includes('公共支出自动下调 1 格（3 个选区）'), '预算失败卡说明公共支出下调整');
  assert(failText.includes('133 → 120') && failText.includes('磐石党 支持率 −3 点') && failText.includes('民意信任 −4'), '失败后果完整展示');
  assert(failText.includes('连续未通过 1 届') && (await page.locator('.budget-warning').count()) === 1, '显示尚未解散的警告');
  await page.screenshot({ path: path.join(OUT, '57-budget-failure.png') });

  console.log('6) 偏斜支持率构造连续两届失败：解散、扣 6 点支持率并重选');
  await loadSkewedState(page);
  assert((await page.locator('.budget-card').count()) === 0, '注入后的第 0 届尚无报告');
  await runTerms(page, 1);
  saved = await getSaved(page);
  budget = saved.state.runtime.history[0].budget;
  assert(budget.status === 'failed' && budget.failureStreak === 1 && !budget.dissolved, '偏斜州第 1 届预算失败（连续 1 届）');
  await runTerms(page, 1);
  saved = await getSaved(page);
  const dissolveReport = saved.state.runtime.history[1];
  budget = dissolveReport.budget;
  assert(budget.status === 'failed' && budget.failureStreak === 2 && budget.dissolved === true, '第 2 届再次失败，连续 2 届，触发解散');
  assert(budget.statusQuo === 104 && budget.spendingAfter === 94, '第二次失败将上限从 104 降至 94');
  assert(budget.supportHit.partyId === 'p_stone' && budget.supportHit.points === 6, '解散届最大党团被扣 6 点支持率');
  assert(budget.trustDelta === -7 && dissolveReport.trust.budgetBonus === -7, '失败 −4 再因解散 −3，共 −7');
  assert(saved.state.runtime.fiscal.failureStreak === 0, '解散后连续失败计数清零');
  assert(dissolveReport.dissolution && dissolveReport.dissolution.triggered === true, 'report.dissolution 记录解散');
  const beforeSeats = dissolveReport.dissolution.before.c_national.partySeats;
  const afterSeats = dissolveReport.elections.c_national.partySeats;
  assert(beforeSeats.p_stone === 16 && afterSeats.p_stone < beforeSeats.p_stone, '重选前磐石党 16 席，重选后减少');
  assert(afterSeats.p_dawn > beforeSeats.p_dawn, '重选后启明党增加席位');
  const dissolveText = await page.locator('.budget-card').innerText();
  assert(dissolveText.includes('预算未过') && dissolveText.includes('磐石党 支持率 −6 点') && dissolveText.includes('民意信任 −7'), '解散卡展示 6 点支持率与 −7 信任');
  assert(dissolveText.includes('连续两届未通过：议会已解散并重新选举'), '解散卡明确说明重选');
  assert((await page.locator('.budget-dissolution').count()) === 1, '有醒目的解散说明');
  assert(dissolveReport.bills.length > 0 && dissolveReport.bills.some((b) => b.byParty && afterSeats.p_dawn > 0 && Object.keys(b.byParty).includes('p_dawn')), '重选后的新议会继续本届立法与投票');
  await page.screenshot({ path: path.join(OUT, '58-budget-dissolution.png') });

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
