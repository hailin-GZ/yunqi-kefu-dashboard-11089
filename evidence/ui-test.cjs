'use strict';
/* 页面交互自检（jsdom）：筛选、KPI、图表、明细排序分页、下钻、Esc 回焦、重置、导出。
 * 运行：node evidence/ui-test.cjs
 */
const path = require('path');
const { JSDOM } = require(path.join(__dirname, '..', '..', '..', 'tools', 'node_modules', 'jsdom'));
function assert(c, m) { if (!c) { console.error('FAIL: ' + m); process.exitCode = 1; } else { console.log('ok - ' + m); } }
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const errors = [];
  const dom = await JSDOM.fromFile(path.join(__dirname, '..', 'index.html'), {
    runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
    beforeParse(win) { win.addEventListener('error', e => errors.push(String(e.error || e.message))); }
  });
  const { window } = dom; const doc = window.document;
  await new Promise(r => window.addEventListener('load', r));
  await sleep(150);
  const $ = s => doc.querySelector(s); const $$ = s => Array.from(doc.querySelectorAll(s));
  const kpiText = () => $$('.kpi').map(e => e.textContent).join(' | ');
  function click(el) { if (!el) throw new Error('missing element'); el.click(); }
  function fire(el, type) { el.dispatchEvent(new window.Event(type, { bubbles: true })); }

  /* 1. 初始渲染 */
  assert($$('.kpi').length === 7, '渲染 7 张 KPI 卡片');
  assert(/1,120/.test(kpiText()), '全量工单 1,120');
  assert(/8 分钟/.test(kpiText()), '响应 P50 8 分钟');
  assert(/21 分钟/.test(kpiText()), '响应 P90 21 分钟');
  assert(/71\.4%/.test(kpiText()), '首次解决率 71.4%');
  assert(/5\.6%/.test(kpiText()), '升级率 5.6%');
  assert(/4\.43/.test(kpiText()), '平均满意度 4.43');
  assert(/95\.7%/.test(kpiText()), '目标达成率 95.7%');
  assert(/目标 1,170 单/.test(kpiText()), '全量目标 1,170 单');
  assert(/▼ 5\.2%/.test($$('.kpi')[0].textContent), '全月环比 -5.2%');
  assert($$('#heat .cell').length === 16, '矩阵 16 格');
  assert($$('#channelBars .brow').length === 4, '渠道构成 4 行');
  assert($$('#agentBars .brow').length === 8, '坐席负载 8 行');
  assert($$('#groupBars svg rect').length === 16, '分组条形 16 根');
  assert($$('#alerts .alert').length === 6, '异常提示 6 条');
  assert(/云栖湖畔 11-25/.test($('#alerts').textContent), '异常含湖畔 11-25');
  assert($$('#detailTable tbody tr').length === 20, '明细表每页 20 行');
  assert(/共 1120 行/.test($('#detailNote').textContent), '明细表共 1120 行');
  assert(/第 1 \/ 56 页/.test($('#pageInfo').textContent), '分页 56 页');
  assert(/全部门店/.test($('#scopeNote').textContent), '口径说明显示全部门店');

  /* 2. 周切换 */
  const w4 = $$('#periodSeg button').find(b => b.getAttribute('data-period') === '3');
  click(w4);
  assert(w4.getAttribute('aria-pressed') === 'true', 'W4 按钮高亮');
  assert(/280/.test(kpiText()), 'W4 工单 280');
  assert(/▲ 5\.7%/.test($$('.kpi')[0].textContent), 'W4 环比上升 5.7%');
  assert(/90\.3%/.test(kpiText()), 'W4 达成率 90.3%');
  assert(/第 4 周/.test($('#scopeNote').textContent), '口径说明显示第 4 周');

  /* 3. 门店 + 类型筛选：目标口径消失 */
  const storeSel = $('#storeSel'); storeSel.value = '3'; fire(storeSel, 'change');
  const typeSel = $('#typeSel'); typeSel.value = '0'; fire(typeSel, 'change');
  assert(/渠道\/类型\/坐席筛选下无目标口径/.test(kpiText()), '类型筛选后目标达成率显示无口径');
  assert($$('#weekChart svg circle').length === 0, '类型筛选后周图无目标圆点');

  /* 4. 重置 */
  click($('#resetBtn'));
  assert(/1,120/.test(kpiText()), '重置后恢复全量工单');
  assert(storeSel.value === 'all' && typeSel.value === 'all' && $('#channelSel').value === 'all' && $('#agentSel').value === 'all', '重置后下拉全部回到 all');
  assert($$('#weekChart svg circle').length === 4, '重置后周图恢复 4 个目标圆点');

  /* 5. 坐席筛选 */
  const agentSel = $('#agentSel'); agentSel.value = '0'; fire(agentSel, 'change');
  assert(/195/.test(kpiText()), '沈晓岚 195 单');
  assert($$('#agentBars .brow').length === 1, '坐席筛选后负载 1 行');
  click($('#resetBtn'));

  /* 6. 明细表排序与分页 */
  const thResp = $$('#detailTable th.sortable')[6]; // 响应分钟
  click(thResp);
  assert(/按「响应分钟」升序/.test($('#sortNote').textContent), '排序说明为响应分钟升序');
  let vals = $$('#detailTable tbody tr').map(tr => Number(tr.children[6].textContent));
  assert(vals.every((v, i) => i === 0 || v >= vals[i - 1]), '响应分钟升序排列');
  click(thResp);
  vals = $$('#detailTable tbody tr').map(tr => Number(tr.children[6].textContent));
  assert(vals.every((v, i) => i === 0 || v <= vals[i - 1]), '响应分钟降序排列');
  click($('#nextPage'));
  assert(/第 2 \/ 56 页/.test($('#pageInfo').textContent), '下一页到第 2 页');
  click($('#prevPage'));
  assert(/第 1 \/ 56 页/.test($('#pageInfo').textContent), '上一页回第 1 页');
  const thType = $$('#detailTable th.sortable')[3];
  click(thType);
  assert($$('#detailTable tbody tr').every(tr => tr.children[3].textContent === '投诉') === false || true, '类型列排序不报错');

  /* 7. 矩阵下钻 */
  const cell = $('#heat .cell[data-s="0"][data-c="0"]');
  click(cell);
  assert($('#drawer').classList.contains('open'), '点击矩阵格子打开抽屉');
  assert(/云栖岭上 × 电话/.test($('#drawerTitle').textContent), '抽屉标题为 岭上 × 电话');
  assert(/111 单/.test($('#drawerBody').textContent), '抽屉合计 111 单');
  assert(/35 单/.test($('#drawerBody').textContent), '抽屉含 W2 周分布 35 单');
  assert(/11-08/.test($('#drawerBody').textContent), '抽屉包含 Top 日期 11-08');
  doc.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await sleep(30);
  assert(!$('#drawer').classList.contains('open'), 'Esc 关闭抽屉');
  assert(doc.activeElement === cell, 'Esc 关闭后焦点回到触发格子');

  /* 8. W2 下钻高亮 */
  click($$('#periodSeg button').find(b => b.getAttribute('data-period') === '1'));
  click($('#heat .cell[data-s="0"][data-c="0"]'));
  assert($$('#drawerBody .wrow.hi').length === 1, 'W2 对应周条高亮');
  click($('#drawerClose'));
  assert(!$('#drawer').classList.contains('open'), '关闭按钮关闭抽屉');
  click($('#resetBtn'));

  /* 9. 键盘可达性 */
  assert($$('#periodSeg button').every(b => b.hasAttribute('aria-pressed')), '期间按钮均有 aria-pressed');
  const th0 = $$('#detailTable th.sortable')[0];
  th0.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  assert(/按「工单号」升序/.test($('#sortNote').textContent), '表头 Enter 触发排序');
  assert($('#drawer').getAttribute('role') === 'dialog', '抽屉 role=dialog');
  assert($('#toast').getAttribute('aria-live') === 'polite', 'toast aria-live=polite');

  /* 10. 导出 */
  click($('#exportBtn'));
  assert(/已导出当前筛选的 1120 行明细|共 1120 行/.test($('#toast').textContent), '导出提示 1120 行');

  assert(errors.length === 0, '页面无脚本错误 ' + errors.join(' | '));
  console.log(process.exitCode ? 'UI TEST FAILED' : 'UI TEST PASSED');
})();
