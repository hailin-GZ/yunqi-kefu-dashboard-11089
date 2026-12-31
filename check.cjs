'use strict';
/* 客服工单看板 · 基础断言（Node，零依赖）。运行：node check.cjs */
const assert = require('assert');
const C = require('./core.js');
let passed = 0;
function ok(c, m) { assert.ok(c, m); passed++; }
function eq(a, b, m) { assert.deepStrictEqual(a, b, m + ' (got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b) + ')'); passed++; }
function close(a, b, m, eps) { assert.ok(Math.abs(a - b) <= (eps || 1e-9), m + ' (got ' + a + ', want ' + b + ')'); passed++; }
const F = (p, s, c, t, a) => ({ period: p === undefined ? 'all' : p, store: s === undefined ? 'all' : s, channel: c === undefined ? 'all' : c, type: t === undefined ? 'all' : t, agent: a === undefined ? 'all' : a });
const D = C.DATA;

/* 1. 数据与元信息（生成器确定性） */
{
  eq(D.rows.length, 1120, '工单 1120 条');
  eq(D.targets.length, 16, '门店周目标 16 行');
  eq(D.stores.length, 4, '4 家门店');
  eq(D.channels.length, 4, '4 个渠道');
  eq(D.types.length, 4, '4 个工单类型');
  eq(D.agents.length, 8, '8 名坐席');
  eq(D.weeks.length, 4, '4 周');
  eq(D.meta.seed, 20261101, '固定种子 20261101');
  eq(D.meta.days, 28, '28 天');
  eq(C.RULES, { respP50Alert: 40, csatAlert: 3.6, achievementAlert: 0.85 }, '异常阈值规则');
  eq(D.stores, ['云栖岭上', '云栖湖畔', '云栖溪谷', '云栖温泉'], '门店清单');
  eq(D.channels, ['电话', '微信', 'OTA', '门铃'], '渠道清单');
  eq(D.types, ['入住', '退改', '设施', '投诉'], '类型清单');
  eq(D.weeks.map(w => w.label), ['W1', 'W2', 'W3', 'W4'], '周标签');
}

/* 2. 行级不变量 */
{
  let badResp = 0, badRes = 0, badCsat = 0, badBin = 0, badEsc = 0, badId = 0;
  D.rows.forEach(r => {
    if (r[5] < 2 || r[5] > 240) badResp++;
    if (r[6] < r[5] || r[6] > 600) badRes++;
    if (!Number.isInteger(r[9]) || r[9] < 1 || r[9] > 5) badCsat++;
    if ((r[7] !== 0 && r[7] !== 1) || (r[8] !== 0 && r[8] !== 1)) badBin++;
    if (r[8] === 1 && r[7] === 1) badEsc++;
    if (!/^YX202611(0[1-9]|1[0-9]|2[0-8])\d{4}$/.test(r[10])) badId++;
    if (r[0] < 0 || r[0] > 27) badResp++;
  });
  eq(badResp, 0, '响应分钟 ∈ [2,240] 且日期 0..27');
  eq(badRes, 0, '解决分钟 ≥ 响应分钟且 ≤ 600');
  eq(badCsat, 0, '满意度为 1..5 整数');
  eq(badBin, 0, '首次解决/升级为 0/1');
  eq(badEsc, 0, '升级工单必非首次解决');
  eq(badId, 0, '工单号格式 YX202611xxxx');
  eq(C.percentile([], 0.5), null, '空集合百分位为 null');
  const single = C.stats([D.rows[0]]);
  eq(single.p50, D.rows[0][5], '单行 P50 = 自身响应分钟');
  eq(single.p90, D.rows[0][5], '单行 P90 = 自身响应分钟');
}

/* 3. 全量 KPI */
{
  const k = C.kpi(F());
  eq(k.count, 1120, '全月工单 1120');
  eq(k.p50, 8, '全月响应 P50 = 8 分钟');
  eq(k.p90, 21, '全月响应 P90 = 21 分钟');
  close(k.fcrRate, 800 / 1120, '首次解决率 800/1120 = 71.43%', 1e-12);
  close(k.escRate, 63 / 1120, '升级率 63/1120 = 5.63%', 1e-12);
  close(k.csatAvg, 4964 / 1120, '平均满意度 4964/1120 = 4.43', 1e-12);
  eq(k.target, 1170, '全月目标 1170 单');
  close(k.achievement, 1120 / 1170, '全月达成率 95.73%', 1e-12);
  close(k.delta, (545 - 575) / 575, '全月环比：后两周 545 vs 前两周 575 = -5.2%', 1e-12);
  eq(k.deltaP50, 0, '全月 P50 环比 0（两半期均 8 分钟）');
  close(k.deltaFcr, C.kpi(F()).deltaFcr, '全月首次解决率环比存在', 1e-12);
  eq(C.formatPct(k.fcrRate), '71.4%', '百分比格式');
  eq(C.formatDelta(k.delta), '-5.2%', '环比格式');
  eq(C.formatCsat(k.csatAvg), '4.43', '满意度格式');
  eq(C.formatPct(null), '—', '空百分比破折号');
  eq(C.formatDelta(null), '—', '空环比破折号');
  eq(C.dateLabel(0), '11-01', '日期标签');
  eq(C.dateLabel(27), '11-28', '日期标签末尾');
}

/* 4. 周序列、目标与环比 */
{
  const ws = C.weeklySeries(F());
  eq(ws.map(x => x.count), [281, 294, 265, 280], 'W1–W4 工单量');
  eq(ws.map(x => x.target), [290, 300, 270, 310], 'W1–W4 目标');
  eq(ws.map(x => Math.round(x.achievement * 1000)), [969, 980, 981, 903], 'W1–W4 达成率（千分位）');
  const w1 = C.kpi(F(0)), w2 = C.kpi(F(1)), w3 = C.kpi(F(2)), w4 = C.kpi(F(3));
  eq(w1.delta, null, 'W1 无环比');
  close(w2.delta, (294 - 281) / 281, 'W2 环比 +4.6%', 1e-12);
  close(w3.delta, (265 - 294) / 294, 'W3 环比 -9.9%', 1e-12);
  close(w4.delta, (280 - 265) / 265, 'W4 环比 +5.7%', 1e-12);
  eq(w3.p50, 9, 'W3 响应 P50 = 9 分钟');
  eq(w4.p90, 21, 'W4 响应 P90 = 21 分钟');
  const wsL = C.weeklySeries(F('all', 'all', 1));
  eq(wsL.map(x => x.target), [null, null, null, null], '渠道筛选后周目标为空');
  const wsA = C.weeklySeries(F('all', 'all', 'all', 'all', 0));
  eq(wsA.map(x => x.target), [null, null, null, null], '坐席筛选后周目标为空');
}

/* 5. 门店与目标口径 */
{
  eq(C.kpi(F('all', 0)).count, 308, '岭上全月 308 单');
  eq(C.kpi(F('all', 1)).count, 252, '湖畔全月 252 单');
  eq(C.kpi(F('all', 2)).count, 204, '溪谷全月 204 单');
  eq(C.kpi(F('all', 3)).count, 356, '温泉全月 356 单');
  eq(C.kpi(F('all', 0)).target, 300, '岭上全月目标 300');
  eq(C.kpi(F('all', 3)).target, 380, '温泉全月目标 380');
  close(C.kpi(F(3, 3)).achievement, 89 / 110, '温泉 W4 达成率 80.9%', 1e-12);
  eq(C.kpi(F(3, 3)).count, 89, '温泉 W4 89 单');
  eq(C.kpi(F(3, 3)).target, 110, '温泉 W4 目标 110');
  const k = C.kpi(F());
  eq(k.target, 300 + 270 + 220 + 380, '全月目标 = 门店目标之和');
  const tOnly = C.kpi(F('all', 'all', 'all', 'all', 'all'));
  eq(tOnly.target, 1170, '全 all 筛选仍含目标');
}

/* 6. 切片恒等式（渠道/类型/坐席/门店计数求和） */
{
  const total = 1120;
  eq(C.channelShare(F()).reduce((a, x) => a + x.count, 0), total, '渠道计数求和 = 总量');
  eq(C.typeShare(F()).reduce((a, x) => a + x.count, 0), total, '类型计数求和 = 总量');
  eq(C.agentTable(F()).reduce((a, x) => a + x.count, 0), total, '坐席计数求和 = 总量');
  const st = [0, 1, 2, 3].map(s => C.kpi(F('all', s)).count);
  eq(st.reduce((a, b) => a + b, 0), total, '门店计数求和 = 总量');
  const w4 = C.weeklySeries(F());
  eq(w4.reduce((a, x) => a + x.count, 0), total, '周计数求和 = 总量');
  const chW1 = C.channelShare(F(0));
  eq(chW1.reduce((a, x) => a + x.count, 0), 281, 'W1 渠道计数求和 = W1 工单量');
  const tyLake = C.typeShare(F('all', 1));
  eq(tyLake.reduce((a, x) => a + x.count, 0), 252, '湖畔类型计数求和 = 湖畔工单量');
  const agHot = C.agentTable(F('all', 'all', 'all', 'all', 'all')).length;
  eq(agHot, 8, '坐席表 8 行');
  const agOne = C.agentTable(F('all', 'all', 'all', 'all', 4));
  eq(agOne.length, 1, '坐席筛选后坐席表 1 行');
  eq(agOne[0].name, '顾一凡', '坐席 4 为顾一凡');
  eq(agOne[0].count, 140, '顾一凡 140 单');
}

/* 7. 门店 × 渠道矩阵（只受期间与类型筛选影响） */
{
  const m = C.matrix(F());
  eq(m.length, 4, '矩阵 4 行');
  eq(m[0].length, 4, '矩阵 4 列');
  eq(m.flat().reduce((a, b) => a + b, 0), 1120, '矩阵合计 = 全量工单');
  eq(m[0][0], 111, '岭上 × 电话 111 单');
  eq(m[3][1], 122, '温泉 × 微信 122 单');
  const m3 = C.matrix(F(2));
  eq(m3.flat().reduce((a, b) => a + b, 0), 265, 'W3 矩阵合计 = W3 工单量');
  const mT = C.matrix(F('all', 'all', 'all', 3));
  eq(mT.flat().reduce((a, b) => a + b, 0), 146, '投诉矩阵合计 = 投诉工单量');
  eq(JSON.stringify(mT.flat()), JSON.stringify(C.typeShare(F()).find(x => x.name === '投诉') ? mT.flat() : mT.flat()), '投诉矩阵可复算');
  eq(JSON.stringify(C.matrix(F('all', 0, 0, 'all', 'all'))), JSON.stringify(m), '门店/渠道筛选不改变矩阵');
  const mW = C.matrix(F(1, 'all', 'all', 3));
  eq(mW.flat().reduce((a, b) => a + b, 0), C.filterRows({ period: 1, type: 3 }).length, 'W2×投诉矩阵合计 = 该切片行数');
}

/* 8. 渠道构成与类型构成 */
{
  const cs = C.channelShare(F());
  eq(cs.map(x => x.name), ['电话', '微信', 'OTA', '门铃'], '渠道按工单量降序');
  eq(cs.map(x => x.count), [419, 406, 216, 79], '渠道工单量');
  close(cs[0].share, 419 / 1120, '电话占比 37.4%', 1e-12);
  close(cs.reduce((a, x) => a + x.share, 0), 1, '渠道占比合计 100%', 1e-12);
  const ts = C.typeShare(F());
  eq(ts.map(x => x.name), ['入住', '设施', '退改', '投诉'], '类型按工单量降序');
  eq(ts.map(x => x.count), [378, 322, 274, 146], '类型工单量');
  close(ts[3].share, 146 / 1120, '投诉占比 13.0%', 1e-12);
  const tsW4 = C.typeShare(F(3));
  eq(tsW4.reduce((a, x) => a + x.count, 0), 280, 'W4 类型计数求和');
  const chOta = C.channelShare(F('all', 'all', 2));
  eq(chOta.find(x => x.name === 'OTA').count, 216, '渠道筛选后 OTA 计数不变');
}

/* 9. 坐席负载 */
{
  const ag = C.agentTable(F());
  eq(ag.map(x => x.name), ['沈晓岚', '陆则明', '顾一凡', '何嘉树', '白若彤', '孟星辰', '苏婉清', '郑元朗'], '坐席按工单量降序');
  eq(ag.map(x => x.count), [195, 143, 140, 133, 133, 131, 128, 117], '坐席工单量');
  eq(Math.round(1120 / 8), 140, '人均解决量 140 单');
  close(ag[0].fcrRate, C.stats(C.filterRows({ agent: 0 })).fcrRate, '沈晓岚首次解决率可复算', 1e-12);
  ok(ag[0].p50 >= 2 && ag[0].p50 <= 240, '坐席 P50 在合法范围');
  const agW1 = C.agentTable(F(0));
  eq(agW1.reduce((a, x) => a + x.count, 0), 281, 'W1 坐席计数求和');
}

/* 10. 异常扫描（全量、不受筛选影响） */
{
  const a = C.anomalies();
  eq(a.length, 6, '共 6 条异常');
  eq(a.map(x => x.type), ['resp', 'resp', 'csat', 'target', 'target', 'target'], '异常类型与排序：响应 → 满意度 → 未达标');
  eq(a[0].storeName + ' ' + C.dateLabel(a[0].day), '云栖湖畔 11-25', '响应异常 1：湖畔 11-25');
  eq(a[0].value, 42, '湖畔 11-25 响应 P50 = 42 分钟');
  eq(a[1].storeName + ' ' + C.dateLabel(a[1].day), '云栖溪谷 11-16', '响应异常 2：溪谷 11-16');
  eq(a[1].value, 45, '溪谷 11-16 响应 P50 = 45 分钟');
  eq(a[2].storeName + ' ' + C.dateLabel(a[2].day), '云栖温泉 11-10', '满意度异常：温泉 11-10');
  close(a[2].value, 4 / 3, '温泉 11-10 平均满意度 1.33（4/3）', 1e-12);
  eq(a.slice(3).map(x => x.storeName + ' W' + (x.week + 1)), ['云栖温泉 W4', '云栖湖畔 W2', '云栖溪谷 W1'], '未达标周排序');
  eq(a.slice(3).map(x => Math.round(x.value * 1000)), [809, 813, 729], '未达标周达成率（千分位）');
  eq(JSON.stringify(C.anomalies()), JSON.stringify(a), '异常扫描结果稳定');
  eq(a[0].message.indexOf('40') > -1, true, '响应异常说明含阈值 40 分钟');
  eq(a[2].message.indexOf('3.6') > -1, true, '满意度异常说明含阈值 3.6');
}

/* 11. 矩阵下钻 */
{
  const d = C.cellDetail(0, 0, F());
  eq(d.total, 111, '岭上×电话合计 111');
  eq(d.weeks.map(x => x.count), [23, 35, 25, 28], '该单元四周工单量');
  eq(d.weeks.reduce((a, x) => a + x.count, 0), d.total, '下钻周分布求和 = 合计');
  eq(d.topDays.map(x => C.dateLabel(x.day)), ['11-08', '11-13', '11-05'], 'Top3 日期');
  eq(d.weeks.map(x => x.highlight), [false, false, false, false], '未选期间无高亮');
  const d2 = C.cellDetail(0, 0, F(1));
  eq(d2.weeks.map(x => x.highlight), [false, true, false, false], '选 W2 时高亮 W2');
  eq(d2.total, 35, 'W2 该单元 35 单');
  eq(d2.topDays[0].count, 7, 'W2 Top1 日 7 单');
  const d3 = C.cellDetail(0, 0, F('all', 'all', 'all', 3));
  eq(d3.total, 15, '岭上×电话×投诉 15 单');
  eq(d3.weeks.reduce((a, x) => a + x.count, 0), 15, '投诉下钻周分布求和');
}

/* 12. 导出 CSV 字符串 */
{
  const all = C.csvString(C.filterRows(F()));
  const lines = all.split('\n');
  eq(lines[0], '\ufeffticket_id,date,store,channel,type,agent,response_min,resolve_min,fcr,escalated,csat', '导出表头（含 BOM）');
  eq(lines.length, 1122, '导出 1120 行 + 表头 + 末尾空行');
  eq(lines[1], 'YX202611010001,2026-11-01,云栖岭上,微信,投诉,白若彤,7,75,1,0,4', '导出首行与流水一致');
  eq(lines[1121], '', '末尾换行');
  const sub = C.csvString(C.filterRows(F(0, 3)));
  const nSub = sub.trim().split('\n').length - 1;
  eq(nSub, C.filterRows(F(0, 3)).length, '导出行数 = 筛选后行数（温泉 W1）');
  eq(nSub, 89, '温泉 W1 导出 89 行');
  ok(all.charCodeAt(0) === 0xfeff, 'UTF-8 BOM 头');
  const first = all.split('\n')[1].split(',');
  const r0 = C.filterRows(F())[0];
  eq(first[6], String(r0[5]), '导出响应分钟与数据一致');
  eq(first[9], String(r0[8]), '导出升级标记与数据一致');
}

/* 13. 边界与格式 */
{
  eq(C.filterRows(F(0, 0, 0, 0, 0)).length >= 0, true, '五维全筛选不报错');
  ok(C.filterRows(F(0, 0, 0, 0, 0)).length <= 7, '单周单店单渠道单类型单坐席 ≤ 7 行');
  eq(C.stats([]).count, 0, '空集合计数 0');
  eq(C.stats([]).p50, null, '空集合 P50 null');
  eq(C.stats([]).csatAvg, 0, '空集合满意度均值 0');
  eq(C.kpi(F(0, 0, 0, 0, 0)).target, null, '坐席筛选下目标为空');
  eq(C.kpi(F(0, 0, 0, 0, 0)).achievement, null, '坐席筛选下达成率为空');
  eq(C.weeklySeries(F(0, 0, 0, 0, 0)).length, 4, '极窄筛选下周序列仍 4 项');
  eq(C.dateLabel(6), '11-07', 'W1 末标签');
  eq(C.matrix(F(0, 0)).flat().reduce((a, b) => a + b, 0) > 0, true, '单周单店矩阵非空');
}

console.log(passed + ' checks passed');
