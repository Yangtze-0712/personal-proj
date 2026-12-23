'use strict';

/*
 * v0.13.2 实时跟随与一届时长测试：
 * 时间流动时检查器/行政机关页签会实时更新；跟随最新可在任意页签保持；
 * “跟随最新”按钮可从旧报告直接跳到最新并恢复自动跟随；每届时长可自定义并持久化。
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
const getTerm = async (page) => {
  const m = (await page.locator('#statusTerm').innerText()).match(/\d+/);
  return m ? Number(m[0]) : 0;
};
const waitTermAtLeast = (page, n) => page.waitForFunction((want) => {
  const m = (document.querySelector('#statusTerm')?.textContent.match(/\d+/) || [0])[0];
  return Number(m) >= want;
}, n, { timeout: 8000 });
async function pauseFlow(page) {
  if (await page.locator('#timeDock').getAttribute('data-state') === 'flowing') {
    await page.locator('#timeFlowBtn').click();
    await page.waitForTimeout(220);
  }
  assert(await page.locator('#timeDock').getAttribute('data-state') === 'paused', '时间已暂停');
}
async function setDuration(page, seconds) {
  await page.locator('#timeDuration').fill(String(seconds));
  await page.locator('#timeDuration').blur();
  await page.waitForTimeout(250);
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

  console.log('1) 一届时长可自定义、延长并持久化；跟随最新默认开启');
  assert(await page.locator('#timeDuration').inputValue() === '3', '默认1×时每届3秒');
  assert((await page.locator('#timeFollowLatest').innerText()).includes('正在跟随最新'), '默认处于“正在跟随最新”');
  await setDuration(page, 5);
  let saved = await getSaved(page);
  assert(saved.termDurationMs === 5000, '可把一届从3秒延长到5秒', saved.termDurationMs);
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(700);
  assert(await page.locator('#timeDuration').inputValue() === '5', '刷新后仍记得5秒的一届时长');
  await setDuration(page, 2);
  saved = await getSaved(page);
  assert(saved.termDurationMs === 2000, '为了测试把一届时长设为2秒', saved.termDurationMs);

  console.log('2) 在检查器里看具体议会：时间流动时实时刷新到最新选举');
  await page.locator('.executive-block').click();
  await page.waitForTimeout(700);
  assert((await page.locator('.side-tab.active').innerText()).includes('行政机关'), '先打开行政机关页签');
  await page.locator('#timeFlowBtn').click();
  await waitTermAtLeast(page, 1);
  await pauseFlow(page);
  let term = await getTerm(page);
  assert(term === 1, '第0届起步第一次流动立即到第1届；已暂停', term);
  saved = await getSaved(page);
  assert(saved.followLatest === true && saved.observeTerm === 1, '跟随模式下观察台届次也同步到第1届');
  await page.locator('.side-tab[data-tab="inspect"]').click();
  await page.waitForTimeout(200);
  await page.locator('.node[data-type="council"][data-id="c_national"]').click();
  await page.waitForTimeout(300);
  let panel = await page.locator('#panel').innerText();
  assert(panel.includes('上届选举') && panel.includes('磐石党 14'), '第1届国家议会检查器显示当时的选举结果');
  await page.locator('#timeFlowBtn').click();
  await waitTermAtLeast(page, term + 1);
  await pauseFlow(page);
  term = await getTerm(page);
  panel = await page.locator('#panel').innerText();
  assert(term === 2, '流动到第2届后暂停', term);
  assert(await page.locator('.side-tab.active').innerText().then((x) => x.includes('检查器')), '仍在同一个检查器，无需切回观察台');
  assert(panel.includes('磐石党 16'), '第2届新席位（磐石党16）已自动刷新进检查器，没有停留在旧届', panel.slice(-260));

  console.log('3) 在行政机关页签：时间流动时实时刷新最新政府摘要');
  await page.locator('.side-tab[data-tab="executive"]').click();
  await page.waitForTimeout(200);
  assert((await page.locator('.executive-summary-strip').innerText()).includes('最新报告：第 2 届'), '行政机关页签显示第2届最新报告');
  await page.locator('#timeFlowBtn').click();
  await waitTermAtLeast(page, term + 1);
  await pauseFlow(page);
  term = await getTerm(page);
  assert(term === 3, '流动到第3届后暂停', term);
  assert((await page.locator('.executive-summary-strip').innerText()).includes('最新报告：第 3 届'), '行政机关页签自动刷新到第3届，无需手动换页');
  saved = await getSaved(page);
  assert(saved.followLatest === true && saved.observeTerm === 3, '行政机关页签也在保持最新');
  await page.screenshot({ path: path.join(OUT, '66-executive-live-follow.png') });

  console.log('4) 从行政机关切回观察台：直接就是最新一届，不再需要点击跳转');
  await page.locator('.side-tab[data-tab="observe"]').click();
  await page.waitForTimeout(300);
  assert((await page.locator('.report-title').innerText()).includes('第 3 届推演报告'), '切回观察台直接显示最新第3届');
  assert(await page.locator('#timeNewReport').isHidden(), '保持最新时不显示滞后的新报告提示');

  console.log('5) 回看旧届后，点“跟随最新”按钮直接跳最新并恢复自动跟随');
  await page.locator('[data-action="term-prev"]').click();
  await page.waitForTimeout(250);
  saved = await getSaved(page);
  assert(saved.followLatest === false, '手动回看旧届/第2届时取消自动跟随');
  assert(!(await page.locator('#timeFollowLatest').innerText()).includes('正在'), '跟随按钮显示“跟随最新”而不是已跟随');
  await page.locator('#timeFlowBtn').click();
  await waitTermAtLeast(page, 4);
  await pauseFlow(page);
  assert((await page.locator('.report-title').innerText()).includes('第 2 届'), '回看旧届时自动流动不抢走旧报告');
  assert(await page.locator('#timeNewReport').isVisible(), '旧届仍出现新报告提示');
  await page.locator('#timeFollowLatest').click();
  await page.waitForTimeout(350);
  saved = await getSaved(page);
  assert((await page.locator('.report-title').innerText()).includes('第 4 届'), '“跟随最新”按钮直接跳到第4届最新报告');
  assert(saved.followLatest === true && saved.observeTerm === 4, '按钮同时恢复跟随最新并写入存档');
  assert(await page.locator('#timeNewReport').isHidden(), '跳到最新后旧报告提示消失');
  assert((await page.locator('#timeFollowLatest').innerText()).includes('正在跟随最新'), '按钮显示正在跟随最新');

  console.log('6) 恢复跟随后再流动：观察台继续自动跟随');
  await page.locator('#timeFlowBtn').click();
  await waitTermAtLeast(page, 5);
  await pauseFlow(page);
  assert((await page.locator('.report-title').innerText()).includes('第 5 届'), '再次流动后观察台自动跟随到第5届');
  saved = await getSaved(page);
  assert(saved.observeTerm === 5 && saved.followLatest === true, '跟随状态在流动后保持');
  assert(await page.locator('#timeDuration').inputValue() === '2', '每届时长设置保持2秒');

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
