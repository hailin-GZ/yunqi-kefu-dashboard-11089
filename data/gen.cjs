'use strict';
/* 确定性生成「云栖民宿集团」2026 年 11 月客服工单流水（虚构）。
 * 运行：node data/gen.cjs  → 写出 tickets.csv、targets.csv、data.js
 * seed 20261101；共 1,120 条工单 + 16 行门店周服务目标。
 */
const fs = require('fs');
const path = require('path');
const dir = __dirname;

function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const rnd = mulberry32(20261101);

const STORES = ['云栖岭上', '云栖湖畔', '云栖溪谷', '云栖温泉'];
const CHANNELS = ['电话', '微信', 'OTA', '门铃'];
const TYPES = ['入住', '退改', '设施', '投诉'];
const AGENTS = ['沈晓岚', '陆则明', '苏婉清', '何嘉树', '顾一凡', '白若彤', '郑元朗', '孟星辰'];

const storeScale = [1.00, 0.82, 0.65, 1.15];
const chShare = [0.38, 0.34, 0.22, 0.06];
const tyShare = [0.34, 0.22, 0.30, 0.14];
const agWeight = [1.25, 1.10, 1.00, 1.00, 0.90, 0.90, 0.85, 0.85];
const DOW = [0.90, 0.85, 0.82, 0.86, 0.95, 1.15, 1.25]; // 周一..周日
const WEEKF = [1.00, 1.05, 0.95, 1.00];
const days = 28;

/* 最大余数法：把 total 按权重分摊成整数 */
function allocate(weights, total) {
  const sum = weights.reduce((a, b) => a + b, 0);
  const raw = weights.map(w => w / sum * total);
  const base = raw.map(x => Math.floor(x));
  let left = total - base.reduce((a, b) => a + b, 0);
  const order = raw.map((x, i) => [x - base[i], i]).sort((a, b) => b[0] - a[0]);
  for (let k = 0; k < left; k++) base[order[k][1]] += 1;
  return base;
}

/* 1) 28 天总量 = 1120（按实际星期取 DOW，11 月日历） */
const dayWeights = [];
for (let d = 0; d < days; d++) {
  const dow = new Date(Date.UTC(2026, 10, d + 1)).getUTCDay(); // 0=Sun
  dayWeights.push(DOW[(dow + 6) % 7] * WEEKF[Math.floor(d / 7)]);
}
const perDay = allocate(dayWeights, 1120);

/* 2) 每天按门店规模分摊 */
const perStoreDay = []; // [day][store]
for (let d = 0; d < days; d++) perStoreDay.push(allocate(storeScale, perDay[d]));

/* 3) 逐工单生成 */
function pickIdx(shares) {
  const sum = shares.reduce((a, b) => a + b, 0);
  const r = rnd() * sum;
  let acc = 0;
  for (let i = 0; i < shares.length; i++) { acc += shares[i]; if (r < acc) return i; }
  return shares.length - 1;
}

let rows = [];
let seq = 0;
for (let d = 0; d < days; d++) {
  for (let s = 0; s < 4; s++) {
    const m = perStoreDay[d][s];
    for (let j = 0; j < m; j++) {
      const c = pickIdx(chShare);
      const t = pickIdx(tyShare);
      const a = pickIdx(agWeight);
      let resp = Math.max(2, Math.round(3 + 22 * Math.pow(rnd(), 2)));
      let resolveExtra = Math.max(5, Math.round(10 + 180 * Math.pow(rnd(), 1.6)));
      let fcr = rnd() < 0.72 ? 1 : 0;
      let esc = (fcr === 0 && rnd() < 0.18) ? 1 : 0;
      let csat = Math.round(4.6 - 0.8 * esc - 0.5 * (t === 3 ? 1 : 0) - 0.5 * (s === 2 ? 0.4 : 0) + (rnd() - 0.5));
      csat = Math.max(1, Math.min(5, csat));
      if (esc === 1) fcr = 0;
      resolveExtra = Math.min(resolveExtra, 590 - resp);
      rows.push({ d, s, c, t, a, resp, resolve: resp + resolveExtra, fcr, esc, csat, seq: ++seq });
    }
  }
}
rows.sort((x, y) => x.d - y.d || x.seq - y.seq);

function medianResp(list) {
  const v = list.map(r => r.resp).sort((a, b) => a - b);
  return v[Math.floor(0.5 * (v.length - 1))];
}
function meanCsat(list) { return list.reduce((a, r) => a + r.csat, 0) / list.length; }

/* 4) 注入 2 个「单店单日响应 P50 > 40 分钟」异常：把该店当日 ⌈m/2⌉ 条工单的响应拉高 */
function injectResp(storeIdx, dayIdx) {
  const list = rows.filter(r => r.s === storeIdx && r.d === dayIdx);
  const m = list.length;
  const need = m - Math.floor((m - 1) / 2); // 排序后中位（下取整秩）及以上全部拉高
  const bump = list.slice(0, need);
  bump.forEach((r, i) => {
    r.resp = 42 + (i % 5) * 8 + Math.floor(6 * rnd()); // 42~74
    r.resolve = Math.max(r.resolve, r.resp + 10);
  });
  return medianResp(list);
}
const med1 = injectResp(2, 15); // 云栖溪谷 11-16
const med2 = injectResp(1, 24); // 云栖湖畔 11-25

/* 5) 注入 1 个「单店单日平均满意度 < 3.6」异常：压低该店当日满意度 */
function injectCsat(storeIdx, dayIdx) {
  const list = rows.filter(r => r.s === storeIdx && r.d === dayIdx);
  list.forEach((r, i) => { r.csat = (i % 3 === 2) ? 2 : 1; });
  return meanCsat(list);
}
const csatLow = injectCsat(3, 9); // 云栖温泉 11-10

/* 6) 目标：按门店×周设定「周处理工单量目标」，制造 3 个达成率 < 85% 的周 */
const factor = {};
for (let s = 0; s < 4; s++) for (let w = 0; w < 4; w++) factor[s + '-' + w] = 0.96 + 0.10 * rnd();
factor['3-3'] = 1.26; // 云栖温泉 W4：约 79.4%
factor['1-1'] = 1.21; // 云栖湖畔 W2：约 82.6%
factor['2-0'] = 1.30; // 云栖溪谷 W1：约 72.9%
const targets = [];
for (let w = 0; w < 4; w++) for (let s = 0; s < 4; s++) {
  const actual = rows.filter(r => r.s === s && Math.floor(r.d / 7) === w).length;
  targets.push({ store: s, week: w, amount: Math.round(actual * factor[s + '-' + w] / 10) * 10 });
}

/* 7) 写 tickets.csv */
const dateOf = d => '2026-11-' + String(d + 1).padStart(2, '0');
const idOf = r => 'YX' + dateOf(r.d).replace(/-/g, '') + String(r.seq).padStart(4, '0');
const head = 'ticket_id,date,store,channel,type,agent,response_min,resolve_min,fcr,escalated,csat';
const lines = rows.map(r => [idOf(r), dateOf(r.d), STORES[r.s], CHANNELS[r.c], TYPES[r.t], AGENTS[r.a], r.resp, r.resolve, r.fcr, r.esc, r.csat].join(','));
fs.writeFileSync(path.join(dir, 'tickets.csv'), head + '\n' + lines.join('\n') + '\n', 'utf8');

fs.writeFileSync(path.join(dir, 'targets.csv'), 'store,week,target_tickets\n' + targets.map(t => [STORES[t.store], 'W' + (t.week + 1), t.amount].join(',')).join('\n') + '\n', 'utf8');

/* 8) 写 data.js（浏览器 + Node 均可加载） */
const out = [];
out.push('/* 自动生成，请勿手改：node data/gen.cjs */');
out.push('(function(root,factory){ if(typeof module===\'object\'&&module.exports) module.exports=factory(); else root.TICKET_DATA=factory(); })(typeof self!==\'undefined\'?self:this, function(){');
out.push('  return ' + JSON.stringify({
  meta: { title: '云栖民宿集团 2026 年 11 月客服工单流水（虚构）', unit: 'tickets', generatedBy: 'data/gen.cjs', seed: 20261101, days: 28 },
  stores: STORES, channels: CHANNELS, types: TYPES, agents: AGENTS,
  weeks: [{ id: 0, label: 'W1', range: '11-01~11-07' }, { id: 1, label: 'W2', range: '11-08~11-14' }, { id: 2, label: 'W3', range: '11-15~11-21' }, { id: 3, label: 'W4', range: '11-22~11-28' }],
  targets: targets.map(t => [t.store, t.week, t.amount]),
  rows: rows.map(r => [r.d, r.s, r.c, r.t, r.a, r.resp, r.resolve, r.fcr, r.esc, r.csat, idOf(r)]),
  rules: { respP50Alert: 40, csatAlert: 3.6, achievementAlert: 0.85 }
}).replace(/\},\{/g, '},\n{').replace(/\],\[/g, '],\n[') + '; });');
fs.writeFileSync(path.join(dir, 'data.js'), out.join('\n') + '\n', 'utf8');

console.log('rows', rows.length, 'targets', targets.length);
console.log('injected resp median', med1, med2, 'csat mean', csatLow.toFixed(2));
console.log('data.js bytes', fs.statSync(path.join(dir, 'data.js')).size);
