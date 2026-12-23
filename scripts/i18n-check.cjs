'use strict';

/*
 * 英文版（v0.8）浏览器测试：语言切换、URL 参数、存档保持、全界面无残留中文、
 * 以及英文长标签在 1280px 宽度下不溢出。
 * 需先启动 scripts/serve.mjs。用法：node scripts/i18n-check.cjs
 */
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright-core');

const EDGE = process.env.EDGE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = process.env.CW_URL || 'http://127.0.0.1:4318/dist/index.html';
const OUT = path.resolve(process.env.CW_SHOTS || path.join(__dirname, '..', 'shots'));
const assert = (cond, msg) => { if (!cond) throw new Error('ASSERT: ' + msg); console.log('  ✔ ' + msg); };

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
    let n;
    while ((n = w.nextNode())) {
      const t = n.nodeValue.replace(/\s+/g, ' ').trim();
      if (t) out.push(t);
    }
    for (const el of document.querySelectorAll('[title],[aria-label],[placeholder]')) {
      if (el.closest('[data-i18n-skip]')) continue;
      for (const attr of ['title', 'aria-label', 'placeholder']) {
        const v = el.getAttribute(attr);
        if (v && /[\u4e00-\u9fff]/.test(v)) out.push(`@${attr} ${v}`);
      }
    }
    return out;
  });
}

async function switchLang(page) {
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

  console.log('1) 中文界面先推演一届，再用调色板右上角的 EN 切换语言');
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForTimeout(900);
  assert(await page.locator('html').getAttribute('lang') === 'zh-CN', '默认 html lang = zh-CN');
  assert((await page.locator('#langBtn').innerText()) === 'EN', '中文界面按钮显示 EN');
  await page.locator('#runTermBtn').click();
  await page.waitForTimeout(850);
  assert((await page.locator('.report-title').innerText()).includes('第 1 届推演报告'), '中文界面已推演到第 1 届');
  await switchLang(page);
  assert(page.url().includes('lang=en'), '切换后 URL 带 ?lang=en');
  assert(await page.locator('html').getAttribute('lang') === 'en', '切换后 html lang = en');
  assert((await page.locator('#langBtn').innerText()) === '中文', '英文界面按钮显示“中文”');
  assert((await page.locator('.report-title').innerText()).includes('Term 1 Simulation Report'), '切换语言不丢推演存档：仍是第 1 届报告');
  assert((await page.locator('#statusTerm').innerText()) === 'Simulated 1 term', '状态显示“Simulated 1 term”（单数）');
  assert(await page.locator('.side-tab.active').innerText().then((t) => t.includes('Reports')), '仍停在 Reports 标签');
  assert((await page.title()).includes('Constitution Workshop'), '浏览器标题已英文化');
  assert((await page.locator('.efficiency-card .efficiency-level').innerText()).includes('Friction'), '效率卡等级为 Friction');
  assert((await page.locator('.efficiency-card').innerText()).toLowerCase().includes('legislative efficiency'), '效率卡标题为 Legislative Efficiency');
  const ruleOut = await page.evaluate(() => [
    window.PolityI18n.translateText('“My Council”还没有选民来源：从下方积木顶部的圆点拖一条线到它。', 'en'),
    window.PolityI18n.translateText('“My Council”有 30 席，超过按人口计算的席位上限 20。请减少席位或提高代表密度 λ。', 'en'),
    window.PolityI18n.translateText('第 3 届推演完成：通过 2 部法律 · 4 件选区事件。', 'en')
  ]);
  assert(ruleOut[0].includes('“My Council” has no voter source yet'), '带自定义名称的未接线校验提示可译为英文');
  assert(ruleOut[1].includes('exceeding the population-based cap of 20'), '带自定义名称与数字的席位上限校验提示可译为英文');
  assert(ruleOut.every((t) => !/[\u4e00-\u9fff]/.test(t)), '英文模板规则不会残留中文');
  assert(ruleOut[2].includes('Term 3 simulation complete') && ruleOut[2].includes('2 laws passed'), '英文推演完成提示保留动态届次与数量');

  console.log('2) 语言偏好与 URL 参数');
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForTimeout(800);
  assert((await page.locator('.report-title').innerText()).includes('Term 1 Simulation Report'), '不带 ?lang=en 重开也记住英文偏好');
  await switchLang(page);
  assert(!page.url().includes('lang=en'), '切回中文后 URL 不带 lang=en');
  assert(await page.locator('html').getAttribute('lang') === 'zh-CN', '切回中文后 html lang = zh-CN');
  assert((await page.locator('.report-title').innerText()).includes('第 1 届推演报告'), '切回中文仍保留第 1 届存档');
  await page.goto(`${BASE}?lang=en`, { waitUntil: 'load' });
  await page.waitForTimeout(800);
  assert((await page.locator('.report-title').innerText()).includes('Term 1 Simulation Report'), '?lang=en 可直接强制英文（优先于本地偏好）');

  console.log('3) 英文界面逐屏检查：主界面、观察台、社会设定、事件框、检查器、帮助');
  const leftovers = [];
  const checkNoChinese = async (label) => {
    const rest = await chineseLeftovers(page);
    leftovers.push(...rest.map((t) => `${label}: ${t}`));
    assert(rest.length === 0, `${label}：无残留中文${rest.length ? ' -> ' + rest.slice(0, 6).join(' || ') : ''}`);
  };
  await checkNoChinese('英文首屏');
  await page.locator('.efficiency-details summary').click();
  await page.waitForTimeout(180);
  await checkNoChinese('英文报告与展开的效率说明');
  await page.screenshot({ path: path.join(OUT, '43-english-report.png') });
  await page.locator('.side-tab[data-tab="society"]').click();
  await page.waitForTimeout(280);
  await checkNoChinese('Society 英文设定');
  await page.locator('.side-tab[data-tab="events"]').click();
  await page.waitForTimeout(280);
  await checkNoChinese('Events 英文事件框');
  await page.locator('.side-tab[data-tab="inspect"]').click();
  await page.waitForTimeout(200);
  await page.locator('.node.council').first().click({ position: { x: 38, y: 26 } });
  await page.waitForTimeout(280);
  await checkNoChinese('英文议会检查器');
  await page.locator('.topbar [data-action="open-help"]').click();
  await page.waitForTimeout(280);
  await checkNoChinese('英文玩法说明（含效率公式段落）');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(180);

  console.log('4) 英文空白制度、国家议会选择框、青川与双河预设');
  await page.locator('[data-template="blank"]').click();
  await page.waitForTimeout(320);
  await checkNoChinese('英文空白制度');
  await page.locator('#emptyState [data-add="district"]').click();
  await page.waitForTimeout(220);
  await page.locator('#palette [data-add="national"]').click();
  await page.waitForTimeout(280);
  await checkNoChinese('英文国家议会选择框');
  await page.keyboard.press('Escape');
  await page.locator('[data-template="qingchuan"]').click();
  await page.waitForTimeout(400);
  await checkNoChinese('Qingchuan 初始英文');
  await page.locator('#runTermBtn').click();
  await page.waitForTimeout(700);
  await checkNoChinese('Qingchuan 英文报告（较顺畅）');
  await page.screenshot({ path: path.join(OUT, '45-english-smooth.png') });
  await page.locator('[data-template="shuanghe"]').click();
  await page.waitForTimeout(450);
  await page.locator('#runTermBtn').click();
  await page.waitForTimeout(850);
  await checkNoChinese('Two Rivers 英文两院制报告');
  assert(leftovers.length === 0, '英文全流程没有残留未翻译中文');
  await page.screenshot({ path: path.join(OUT, '44-english-bicameral.png') });

  console.log('5) 1280px 英文长标签不横向溢出、状态栏标题不被截断');
  const context2 = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page2 = await context2.newPage();
  page2.on('pageerror', (err) => errors.push(`PAGEERROR(1280) ${err.message}`));
  page2.on('console', (msg) => { if (msg.type() === 'error') errors.push(`CONSOLE(1280) ${msg.text()}`); });
  await page2.goto(`${BASE}?lang=en`, { waitUntil: 'load' });
  await page2.waitForTimeout(800);
  const metrics = await page2.evaluate(() => {
    const title = document.querySelector('.status-title');
    const blocks = [...document.querySelectorAll('.palette-block')].map((el) => {
      const icon = el.querySelector('.block-icon');
      const strong = el.querySelector('.block-copy strong');
      const after = getComputedStyle(icon, '::after').content.replace(/^"|"$/g, '');
      return {
        initial: after,
        iconClipped: icon.scrollWidth > icon.clientWidth + 1,
        title: strong.textContent,
        titleHeight: strong.getBoundingClientRect().height
      };
    });
    const templateClipped = [...document.querySelectorAll('.template-btn')].some((el) => {
      const br = el.getBoundingClientRect();
      return [...el.querySelectorAll('.template-badge, .template-note')].some((child) => child.getBoundingClientRect().right > br.right + 1);
    });
    const palette = document.querySelector('.palette');
    return {
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      titleFits: title.clientWidth >= title.scrollWidth,
      statusRight: document.querySelector('.top-status').getBoundingClientRect().right,
      actionsLeft: document.querySelector('.top-actions').getBoundingClientRect().left,
      blocks,
      templateClipped,
      paletteOverflow: palette.scrollWidth - palette.clientWidth,
      nodeTitlesFit: [...document.querySelectorAll('.node-title')].every((el) => el.scrollWidth <= el.clientWidth + 1)
    };
  });
  assert(metrics.overflow === 0, '1280px 英文界面无横向溢出');
  assert(metrics.titleFits, 'Hekou Republic 在状态栏中完整显示');
  assert(metrics.statusRight <= metrics.actionsLeft, '状态栏不与右侧按钮重叠');
  assert(metrics.blocks.map((b) => b.initial).join('') === 'DCPE', '英文积木方块改用首字母 D / C / P / E');
  assert(metrics.blocks.every((b) => !b.iconClipped), '英文方块首字母完整显示，不再裁切');
  assert(metrics.blocks.map((b) => b.title).join('|') === 'District|Council|Parliament|Executive', '英文积木标题使用短标签 District / Council / Parliament / Executive');
  assert(metrics.blocks.every((b) => b.titleHeight <= 20), '英文积木标题全部单行显示，不再换行重叠');
  assert(metrics.templateClipped === false, '英文预设标题、徽章与说明均在卡片边界内');
  assert(metrics.paletteOverflow === 0, '1280px 英文积木盒无横向溢出');
  assert(metrics.nodeTitlesFit, '英文节点名称完整显示，不用省略号');
  await page2.screenshot({ path: path.join(OUT, '42-english-initial.png') });

  // 时间流动中的动态状态也要翻译，并且不能撑破时间面板。
  await page2.locator('#timeFlowBtn').click();
  await page2.waitForFunction(() => document.querySelector('#timeDock').dataset.state === 'flowing', null, { timeout: 3000 });
  await page2.waitForTimeout(250);
  assert((await page2.locator('#timeStatus').innerText()) === 'Time flowing', '英文时间流动状态为 Time flowing');
  assert(/^Next term in [\d.]+ s$/.test(await page2.locator('#timeCountdown').innerText()), '英文倒计时为 Next term in N s');
  const flowLeft = await chineseLeftovers(page2);
  assert(flowLeft.length === 0, '英文时间流动中无残留中文（含暂停按钮与属性）' + (flowLeft.length ? ' -> ' + flowLeft.slice(0, 4).join(' || ') : ''));
  await page2.locator('#timeFlowBtn').click();
  await page2.waitForTimeout(200);
  assert((await page2.locator('#timeStatus').innerText()) === 'Time is paused', '英文暂停状态为 Time is paused');
  await context2.close();

  if (errors.length) {
    console.error('\n浏览器错误：');
    errors.forEach((e) => console.error(e));
    process.exitCode = 1;
  } else {
    console.log('\n浏览器控制台没有错误。');
  }
  await context.close().catch(() => {});
  await browser.close();
}

main().catch((err) => { console.error(err); process.exit(1); });
