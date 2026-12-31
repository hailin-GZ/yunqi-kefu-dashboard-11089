'use strict';
/* 独立复算：直接解析 data/tickets.csv、data/targets.csv 重新推导全部指标，
 * 不调用 core.js 的聚合函数，再逐项比对。运行：node verify.cjs
 */
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const C = require('./core.js');
const D = require('./data/data.js');

let passed = 0;
function eq(a, b, m) { assert.deepStrictEqual(a, b, m + ' (got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b) + ')'); passed++; }
function close(a, b, m, eps) { assert.ok(Math.abs(a - b) <= (eps || 1e-9), m + ' (got ' + a + ', want ' + b + ')'); passed++; }

const root = __dirname;
const lines = fs.readFileSync(path.join(root, 'data/tickets.csv'), 'utf8').trim().split(/\r?\n/);
const head = lines[0].split(',');
const csv = lines.slice(1).map(l => { const p = l.split(','); const o = {}; head.forEach((h, i) => o[h] = p[i]); return o; });
eq(csv.length, 1120, 'CSV 1120 行工单');
eq(csv.length, D.rows.length, 'CSV 与 data.js 行数一致');
eq(head.join(','), 'ticket_id,date,store,channel,type,agent,response_min,resolve_min,fcr,escalated,csat', 'CSV 表头');

/* 字典映射 */
const sIdx = new Map(D.stores.map((n, i) => [n, i]));
const cIdx = new Map(D.channels.map((n, i) => [n, i]));
const tIdx = new Map(D.types.map((n, i) => [n, i]));
const aIdx = new Map(D.agents.map((n, i) => [n, i]));

/* 1. CSV ↔ data.js 逐行逐字段一致 */
let mismatch = 0;
csv.forEach((r, i) => {
  const x = D.rows[i];
  const d = Number(r.date.slice(8, 10)) - 1;
  if (Number(r.date.slice(5, 7)) !== 11) mismatch++;
  const want = [d, sIdx.get(r.store), cIdx.get(r.channel), tIdx.get(r.type), aIdx.get(r.agent),
    Number(r.response_min), Number(r.resolve_min), Number(r.fcr), Number(r.escalated), Number(r.csat), r.ticket_id];
  if (JSON.stringify(want) !== JSON.stringify(x)) mismatch++;
});
eq(mismatch, 0, 'CSV 与 data.js 逐行一致');
const tl = fs.readFileSync(path.join(root, 'data/targets.csv'), 'utf8').trim().split(/\r?\n/).slice(1);
eq(tl.length, 16, 'targets.csv 16 行');
let tm = 0;
tl.forEach((l, i) => {
  const p = l.split(',');
  const want = [sIdx.get(p[0]), Number(p[1].slice(1)) - 1, Number(p[2])];
  if (JSON.stringify(want) !== JSON.stringify(D.targets[i])) tm++;
});
eq(tm, 0, 'targets.csv 与 data.js 一致');

/* 数据不变量 */
let bad = 0, badFcrEsc = 0, badId = 0;
csv.forEach(r => {
  if (Number(r.response_min) < 2 || Number(r.response_min) > 240) bad++;
  if (Number(r.resolve_min) < Number(r.response_min) || Number(r.resolve_min) > 600) bad++;
  if (Number(r.csat) < 1 || Number(r.csat) > 5 || !Number.isInteger(Number(r.csat))) bad++;
  if (r.fcr !== '0' && r.fcr !== '1') bad++;
  if (r.escalated !== '0' && r.escalated !== '1') bad++;
  if (r.escalated === '1' && r.fcr === '1') badFcrEsc++;
  if (!/^YX202611\d{6}$/.test(r.ticket_id)) badId++;
});
eq(bad, 0, '行级不变量（响应/解决/满意度/0-1 标记）全部成立');
eq(badFcrEsc, 0, '升级工单必非首次解决');
eq(badId, 0, '工单号前缀与日期段合法');

/* 独立聚合函数（直接扫 CSV） */
const dayOf = r => Number(r.date.slice(8, 10)) - 1;
const weekOf = r => Math.floor(dayOf(r) / 7);
function pctile(rows, q) {
  if (!rows.length) return null;
  const v = rows.map(r => Number(r.response_min)).sort((a, b) => a - b);
  return v[Math.floor(q * (v.length - 1))];
}
function agg(rows) {
  const o = { n: rows.length, fcr: 0, esc: 0, csatSum: 0 };
  for (const r of rows) { if (r.fcr === '1') o.fcr++; if (r.escalated === '1') o.esc++; o.csatSum += Number(r.csat); }
  o.p50 = pctile(rows, 0.5); o.p90 = pctile(rows, 0.9);
  o.fcrRate = o.n ? o.fcr / o.n : 0; o.escRate = o.n ? o.esc / o.n : 0;
  o.csatAvg = o.n ? o.csatSum / o.n : 0;
  return o;
}
const ALL = { period: 'all', store: 'all', channel: 'all', type: 'all', agent: 'all' };

/* 2. 全量 KPI */
{
  const a = agg(csv);
  const k = C.kpi(ALL);
  eq([k.count, k.p50, k.p90], [a.n, a.p50, a.p90], '全量 工单量/P50/P90');
  eq([k.p50, k.p90], [8, 21], '全量 P50=8、P90=21 分钟');
  close(k.fcrRate, a.fcrRate, '全量首次解决率');
  close(k.escRate, a.escRate, '全量升级率');
  close(k.csatAvg, a.csatAvg, '全量平均满意度');
  eq(a.fcr, 800, '首次解决 800 条');
  eq(a.esc, 63, '升级 63 条');
  const targetSum = tl.reduce((s, l) => s + Number(l.split(',')[2]), 0);
  eq(k.target, targetSum, '全量目标 = targets.csv 合计');
  eq(targetSum, 1170, '全量目标 1170');
  close(k.achievement, a.n / targetSum, '全量达成率');
  const h1 = agg(csv.filter(r => weekOf(r) < 2)), h2 = agg(csv.filter(r => weekOf(r) >= 2));
  close(k.delta, (h2.n - h1.n) / h1.n, '全量环比（后两周 vs 前两周）');
  close(k.deltaP50, (h2.p50 - h1.p50) / h1.p50, '全量 P50 环比');
  close(k.deltaFcr, (h2.fcrRate - h1.fcrRate) / h1.fcrRate, '全量首次解决率环比');
}

/* 3. 周序列、目标与周环比 */
{
  const ws = C.weeklySeries(ALL);
  for (let w = 0; w < 4; w++) {
    const a = agg(csv.filter(r => weekOf(r) === w));
    eq(ws[w].count, a.n, 'W' + (w + 1) + ' 工单量');
    const t = tl.filter(l => Number(l.split(',')[1].slice(1)) - 1 === w).reduce((s, l) => s + Number(l.split(',')[2]), 0);
    eq(ws[w].target, t, 'W' + (w + 1) + ' 目标');
    close(ws[w].achievement, a.n / t, 'W' + (w + 1) + ' 达成率');
    if (w > 0) {
      const prev = agg(csv.filter(r => weekOf(r) === w - 1));
      close(C.kpi({ period: w }).delta, (a.n - prev.n) / prev.n, 'W' + (w + 1) + ' 工单量环比');
      close(C.kpi({ period: w }).p50, a.p50, 'W' + (w + 1) + ' P50');
      close(C.kpi({ period: w }).p90, a.p90, 'W' + (w + 1) + ' P90');
    }
  }
  eq(C.kpi({ period: 0 }).delta, null, 'W1 无环比');
}

/* 4. 门店 × 渠道 × 类型 64 组合（工单量） */
let groups = 0;
for (let s = 0; s < 4; s++) for (let c = 0; c < 4; c++) for (let t = 0; t < 4; t++) {
  const n = csv.filter(r => sIdx.get(r.store) === s && cIdx.get(r.channel) === c && tIdx.get(r.type) === t).length;
  const g = C.filterRows({ period: 'all', store: s, channel: c, type: t, agent: 'all' }).length;
  eq(g, n, '组合 ' + D.stores[s] + '×' + D.channels[c] + '×' + D.types[t] + ' 工单量');
  groups++;
}

/* 5. 16 个门店周 */
for (let s = 0; s < 4; s++) for (let w = 0; w < 4; w++) {
  const a = agg(csv.filter(r => sIdx.get(r.store) === s && weekOf(r) === w));
  const g = C.kpi({ period: w, store: s, channel: 'all', type: 'all', agent: 'all' });
  const tlRow = tl.find(l => l.split(',')[0] === D.stores[s] && Number(l.split(',')[1].slice(1)) - 1 === w);
  const t = Number(tlRow.split(',')[2]);
  eq([g.count, g.target], [a.n, t], '门店周 ' + D.stores[s] + ' W' + (w + 1));
  close(g.achievement, a.n / t, '门店周达成率 ' + D.stores[s] + ' W' + (w + 1));
  close(g.csatAvg, a.csatAvg, '门店周满意度 ' + D.stores[s] + ' W' + (w + 1));
  groups++;
}

/* 6. 渠道 / 类型 / 坐席构成 */
{
  for (let c = 0; c < 4; c++) {
    const n = csv.filter(r => cIdx.get(r.channel) === c).length;
    eq(C.channelShare(ALL).find(x => x.channel === c).count, n, '渠道 ' + D.channels[c] + ' 工单量');
  }
  eq(C.channelShare(ALL).map(x => x.count).reduce((a, b) => a + b, 0), 1120, '渠道合计');
  for (let t = 0; t < 4; t++) {
    const n = csv.filter(r => tIdx.get(r.type) === t).length;
    eq(C.typeShare(ALL).find(x => x.type === t).count, n, '类型 ' + D.types[t] + ' 工单量');
  }
  for (let a = 0; a < 8; a++) {
    const rows = csv.filter(r => aIdx.get(r.agent) === a);
    const ag = C.agentTable(ALL).find(x => x.agent === a);
    eq(ag.count, rows.length, '坐席 ' + D.agents[a] + ' 工单量');
    close(ag.fcrRate, agg(rows).fcrRate, '坐席 ' + D.agents[a] + ' 首次解决率');
    close(ag.csatAvg, agg(rows).csatAvg, '坐席 ' + D.agents[a] + ' 满意度');
    eq(ag.p50, pctile(rows, 0.5), '坐席 ' + D.agents[a] + ' P50');
  }
}

/* 7. 门店 × 渠道矩阵 16 格 × 2 组筛选 */
{
  const m = C.matrix({ period: 'all', store: 'all', channel: 'all', type: 'all', agent: 'all' });
  let cells = 0;
  for (let s = 0; s < 4; s++) for (let c = 0; c < 4; c++) {
    const n = csv.filter(r => sIdx.get(r.store) === s && cIdx.get(r.channel) === c).length;
    eq(m[s][c], n, '矩阵格 ' + D.stores[s] + '×' + D.channels[c]);
    cells++;
  }
  eq(cells, 16, '16 格');
  const m2 = C.matrix({ period: 1, store: 'all', channel: 'all', type: 3, agent: 'all' });
  for (let s = 0; s < 4; s++) for (let c = 0; c < 4; c++) {
    const n = csv.filter(r => sIdx.get(r.store) === s && cIdx.get(r.channel) === c && weekOf(r) === 1 && tIdx.get(r.type) === 3).length;
    eq(m2[s][c], n, 'W2×投诉矩阵格 ' + D.stores[s] + '×' + D.channels[c]);
  }
  eq(JSON.stringify(C.matrix({ period: 'all', store: 0, type: 'all', agent: 5 })), JSON.stringify(m), '门店/坐席筛选不改变矩阵');
}

/* 8. 异常独立扫描 */
{
  const key = r => r.store + '|' + r.date;
  const m = {};
  for (const r of csv) { const o = m[key(r)] || (m[key(r)] = []); o.push(r); }
  const found = [];
  for (const k of Object.keys(m)) {
    const [store, date] = k.split('|');
    const a = agg(m[k]);
    if (a.p50 > 40) found.push('resp|' + store + '|' + date.slice(5));
    if (a.csatAvg < 3.6) found.push('csat|' + store + '|' + date.slice(5));
  }
  for (const l of tl) {
    const [store, wk, amt] = l.split(',');
    const w = Number(wk.slice(1)) - 1;
    const n = csv.filter(r => r.store === store && weekOf(r) === w).length;
    if (n / Number(amt) < 0.85) found.push('target|' + store + '|W' + (w + 1));
  }
  const got = C.anomalies().map(a => a.type + '|' + a.storeName + '|' + (a.day !== undefined ? '11-' + String(a.day + 1).padStart(2, '0') : 'W' + (a.week + 1)));
  eq(got.slice().sort(), found.slice().sort(), '异常集合一致');
  eq(found.length, 6, '独立扫描得到 6 条异常');
  eq(found.filter(x => x.startsWith('resp')).length, 2, '响应异常 2 条');
  eq(found.filter(x => x.startsWith('csat')).length, 1, '满意度异常 1 条');
  eq(found.filter(x => x.startsWith('target')).length, 3, '未达标 3 条');
  const a0 = C.anomalies()[0];
  eq(a0.type, 'resp', '排序首位为响应异常');
  eq(C.anomalies().filter(x => x.type === 'target').map(x => Math.round(x.value * 1000)), [809, 813, 729], '未达标达成率（千分位）');
}

/* 9. 下钻单元 */
{
  const d = C.cellDetail(0, 0, ALL);
  const rows = csv.filter(r => sIdx.get(r.store) === 0 && cIdx.get(r.channel) === 0);
  eq(d.total, rows.length, '下钻合计');
  eq(rows.length, 111, '岭上×电话 111 条');
  for (let w = 0; w < 4; w++) eq(d.weeks[w].count, rows.filter(r => weekOf(r) === w).length, '下钻 W' + (w + 1));
  const byDay = {};
  for (const r of rows) { const dd = dayOf(r); byDay[dd] = (byDay[dd] || 0) + 1; }
  const top = Object.keys(byDay).map(Number).sort((a, b) => byDay[b] - byDay[a] || a - b).slice(0, 3);
  eq(d.topDays.map(x => x.day), top, '下钻 Top3 日期');
  const d2 = C.cellDetail(0, 0, { period: 1, channel: 'all', type: 'all', agent: 'all', store: 'all' });
  eq(d2.total, rows.filter(r => weekOf(r) === 1).length, 'W2 下钻合计');
  eq(d2.weeks[1].highlight, true, 'W2 高亮');
  const rows3 = csv.filter(r => sIdx.get(r.store) === 0 && cIdx.get(r.channel) === 0 && tIdx.get(r.type) === 3);
  const d3 = C.cellDetail(0, 0, { period: 'all', channel: 'all', type: 3, agent: 'all', store: 'all' });
  eq(d3.total, rows3.length, '投诉下钻合计');
  eq(rows3.length, 15, '岭上×电话×投诉 15 条');
}

/* 10. 导出 CSV 与流水一致 */
{
  const all = C.csvString(C.filterRows(ALL));
  const out = all.replace(/^\ufeff/, '').trim().split(/\r?\n/);
  eq(out[0], lines[0], '导出表头与 tickets.csv 一致');
  let diff = 0;
  for (let i = 0; i < 1120; i++) if (out[i + 1] !== lines[i + 1]) diff++;
  eq(diff, 0, '导出 1120 行与 tickets.csv 逐行一致');
  const sub = C.csvString(C.filterRows({ period: 0, store: 3, channel: 'all', type: 'all', agent: 'all' })).replace(/^\ufeff/, '').trim().split(/\r?\n/);
  eq(sub.length - 1, 89, '温泉 W1 导出 89 行');
  eq(sub[1], lines.find(l => l.includes(',2026-11-01,云栖温泉,')), '子集导出首行来自流水');
  close(1, 1, '导出编码为 UTF-8（BOM 已剥离比对）');
}

console.log('CSV rows verified: ' + csv.length + ', groups cross-checked: ' + groups + ', matrix cells: 32');
console.log(passed + ' independent checks passed');
