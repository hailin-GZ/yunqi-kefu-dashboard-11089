/*
 * 云栖民宿集团 · 客服工单看板 —— 指标计算核心（UMD）
 * 所有函数均为纯函数：输入数据 + 筛选条件，返回结果对象。
 * 行结构：[day, store, channel, type, agent, respMin, resolveMin, fcr, escalated, csat, ticketId]
 * 口径：P50/P90 = 响应分钟升序后取下取整秩 sorted[floor(q×(n−1))]；满意度均值 = 总分 ÷ 条数；
 *       首次解决率 = fcr=1 条数 ÷ 总条数；升级率 = escalated=1 条数 ÷ 总条数。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./data/data.js'));
  else root.TicketCore = factory(root.TICKET_DATA);
})(typeof self !== 'undefined' ? self : this, function (DATA) {
  'use strict';

  var R = { respP50Alert: 40, csatAlert: 3.6, achievementAlert: 0.85 };

  function periodOf(day) { return Math.floor(day / 7); }

  /* 按筛选条件取行。f: {period:'all'|0..3, store:'all'|idx, channel:'all'|idx, type:'all'|idx, agent:'all'|idx} */
  function filterRows(f) {
    f = f || {};
    var p = f.period === undefined ? 'all' : f.period;
    var st = f.store === undefined ? 'all' : f.store;
    var ch = f.channel === undefined ? 'all' : f.channel;
    var ty = f.type === undefined ? 'all' : f.type;
    var ag = f.agent === undefined ? 'all' : f.agent;
    return DATA.rows.filter(function (r) {
      if (p !== 'all' && periodOf(r[0]) !== p) return false;
      if (st !== 'all' && r[1] !== st) return false;
      if (ch !== 'all' && r[2] !== ch) return false;
      if (ty !== 'all' && r[3] !== ty) return false;
      if (ag !== 'all' && r[4] !== ag) return false;
      return true;
    });
  }

  /* 响应分钟百分位（下取整秩）；空集合返回 null */
  function percentile(rows, q) {
    if (!rows.length) return null;
    var v = rows.map(function (r) { return r[5]; }).sort(function (a, b) { return a - b; });
    return v[Math.floor(q * (v.length - 1))];
  }

  function stats(rows) {
    var o = { count: rows.length, respSum: 0, resolveSum: 0, fcr: 0, esc: 0, csatSum: 0 };
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      o.respSum += r[5]; o.resolveSum += r[6];
      if (r[7] === 1) o.fcr++;
      if (r[8] === 1) o.esc++;
      o.csatSum += r[9];
    }
    o.p50 = percentile(rows, 0.5);
    o.p90 = percentile(rows, 0.9);
    o.fcrRate = o.count ? o.fcr / o.count : 0;
    o.escRate = o.count ? o.esc / o.count : 0;
    o.csatAvg = o.count ? o.csatSum / o.count : 0;
    return o;
  }

  /* 全量目标（门店×周的处理量），渠道/类型/坐席筛选下无口径 */
  function targetFor(store, period) {
    var t = 0;
    for (var i = 0; i < DATA.targets.length; i++) {
      var x = DATA.targets[i];
      if (period !== 'all' && x[1] !== period) continue;
      if (store !== 'all' && x[0] !== store) continue;
      t += x[2];
    }
    return t;
  }

  function pctDelta(cur, prev) {
    if (prev === 0 || prev === null || prev === undefined) return null;
    return (cur - prev) / prev;
  }

  function matchOther(r, f) {
    if (f.store !== undefined && f.store !== 'all' && r[1] !== f.store) return false;
    if (f.channel !== undefined && f.channel !== 'all' && r[2] !== f.channel) return false;
    if (f.type !== undefined && f.type !== 'all' && r[3] !== f.type) return false;
    if (f.agent !== undefined && f.agent !== 'all' && r[4] !== f.agent) return false;
    return true;
  }

  /* 环比对照期间：单周 n>0 → 第 n−1 周；全部 → 后两周与前两周；第 1 周无对照 */
  function prevFilter(f) {
    var p = f.period === undefined ? 'all' : f.period;
    var base = { store: f.store, channel: f.channel, type: f.type, agent: f.agent };
    if (p === 'all') return { mode: 'halves' };
    if (p === 0) return null;
    base.period = p - 1;
    return { mode: 'week', filter: base };
  }

  /* KPI（含环比）：工单量、响应 P50、首次解决率 */
  function kpi(f) {
    f = f || {};
    var p = f.period === undefined ? 'all' : f.period;
    var cur = stats(filterRows(f));
    var fullScope = (f.channel === 'all' || f.channel === undefined) &&
      (f.type === 'all' || f.type === undefined) && (f.agent === 'all' || f.agent === undefined);
    var target = fullScope ? targetFor(f.store === undefined ? 'all' : f.store, p) : null;
    var out = {
      count: cur.count, p50: cur.p50, p90: cur.p90, fcrRate: cur.fcrRate, escRate: cur.escRate,
      csatAvg: cur.csatAvg, target: target,
      achievement: (target && target > 0) ? cur.count / target : null,
      delta: null, deltaP50: null, deltaFcr: null
    };
    var pf = prevFilter(f);
    if (pf) {
      if (pf.mode === 'week') {
        var prev = stats(filterRows(pf.filter));
        out.delta = pctDelta(cur.count, prev.count);
        out.deltaP50 = pctDelta(cur.p50, prev.p50);
        out.deltaFcr = pctDelta(cur.fcrRate, prev.fcrRate);
      } else {
        var a = stats(DATA.rows.filter(function (r) { return r[0] < 14 && matchOther(r, f); }));
        var b = stats(DATA.rows.filter(function (r) { return r[0] >= 14 && matchOther(r, f); }));
        out.delta = pctDelta(b.count, a.count);
        out.deltaP50 = pctDelta(b.p50, a.p50);
        out.deltaFcr = pctDelta(b.fcrRate, a.fcrRate);
      }
    }
    return out;
  }

  /* 周工单量序列（含目标，目标仅在全渠道全类型全坐席时给出） */
  function weeklySeries(f) {
    f = f || {};
    var fullScope = (f.channel === 'all' || f.channel === undefined) &&
      (f.type === 'all' || f.type === undefined) && (f.agent === 'all' || f.agent === undefined);
    var out = [];
    for (var w = 0; w < 4; w++) {
      var s = stats(filterRows({ period: w, store: f.store, channel: f.channel, type: f.type, agent: f.agent }));
      var t = fullScope ? targetFor(f.store === undefined ? 'all' : f.store, w) : null;
      out.push({ week: w, label: DATA.weeks[w].label, count: s.count, target: t, achievement: t ? s.count / t : null });
    }
    return out;
  }

  /* 门店 × 渠道 工单量矩阵（只受期间与类型筛选影响） */
  function matrix(f) {
    f = f || {};
    var p = f.period === undefined ? 'all' : f.period;
    var ty = f.type === undefined ? 'all' : f.type;
    var m = [];
    for (var s = 0; s < DATA.stores.length; s++) {
      var row = [];
      for (var c = 0; c < DATA.channels.length; c++) {
        var n = DATA.rows.filter(function (r) {
          return r[1] === s && r[2] === c && (p === 'all' || periodOf(r[0]) === p) && (ty === 'all' || r[3] === ty);
        }).length;
        row.push(n);
      }
      m.push(row);
    }
    return m;
  }

  /* 渠道构成（跟随全部筛选，按工单量降序） */
  function channelShare(f) {
    var total = filterRows(f).length;
    var out = [];
    for (var c = 0; c < DATA.channels.length; c++) {
      var n = filterRows({ period: f.period, store: f.store, channel: c, type: f.type, agent: f.agent }).length;
      out.push({ channel: c, name: DATA.channels[c], count: n, share: total ? n / total : 0 });
    }
    out.sort(function (a, b) { return b.count - a.count; });
    return out;
  }

  /* 类型构成（跟随全部筛选，按工单量降序） */
  function typeShare(f) {
    var total = filterRows(f).length;
    var out = [];
    for (var t = 0; t < DATA.types.length; t++) {
      var n = filterRows({ period: f.period, store: f.store, channel: f.channel, type: t, agent: f.agent }).length;
      out.push({ type: t, name: DATA.types[t], count: n, share: total ? n / total : 0 });
    }
    out.sort(function (a, b) { return b.count - a.count; });
    return out;
  }

  /* 坐席负载表（跟随全部筛选，按工单量降序） */
  function agentTable(f) {
    f = f || {};
    var out = [];
    for (var a = 0; a < DATA.agents.length; a++) {
      if (f.agent !== undefined && f.agent !== 'all' && f.agent !== a) continue;
      var s = stats(filterRows({ period: f.period, store: f.store, channel: f.channel, type: f.type, agent: a }));
      out.push({ agent: a, name: DATA.agents[a], count: s.count, p50: s.p50, p90: s.p90,
        fcrRate: s.fcrRate, escRate: s.escRate, csatAvg: s.csatAvg });
    }
    out.sort(function (x, y) { return y.count - x.count; });
    return out;
  }

  /* 全量异常扫描（不受筛选影响）：响应 P50 > 40 分 / 满意度均值 < 3.6 / 周达成率 < 85% */
  function anomalies() {
    var byStoreDay = {};
    for (var i = 0; i < DATA.rows.length; i++) {
      var r = DATA.rows[i];
      var key = r[1] + '_' + r[0];
      var o = byStoreDay[key] || (byStoreDay[key] = { store: r[1], day: r[0], list: [] });
      o.list.push(r);
    }
    var out = [];
    Object.keys(byStoreDay).forEach(function (k) {
      var o = byStoreDay[k];
      var s = stats(o.list);
      if (s.p50 !== null && s.p50 > R.respP50Alert) out.push({ type: 'resp', store: o.store, storeName: DATA.stores[o.store], day: o.day,
        value: s.p50, threshold: R.respP50Alert, message: '单店单日响应 P50 ' + s.p50 + ' 分钟超过 ' + R.respP50Alert + ' 分钟' });
      if (s.count && s.csatAvg < R.csatAlert) out.push({ type: 'csat', store: o.store, storeName: DATA.stores[o.store], day: o.day,
        value: s.csatAvg, threshold: R.csatAlert, message: '单店单日平均满意度 ' + s.csatAvg.toFixed(2) + ' 低于 ' + R.csatAlert });
    });
    for (var t = 0; t < DATA.targets.length; t++) {
      var x = DATA.targets[t];
      var n = DATA.rows.filter(function (r) { return r[1] === x[0] && periodOf(r[0]) === x[1]; }).length;
      var ach = n / x[2];
      if (ach < R.achievementAlert) out.push({ type: 'target', store: x[0], storeName: DATA.stores[x[0]], week: x[1],
        value: ach, threshold: R.achievementAlert, message: '周处理量达成率 ' + (ach * 100).toFixed(1) + '% 低于 ' + (R.achievementAlert * 100) + '%' });
    }
    var rank = { resp: 0, csat: 1, target: 2 };
    out.sort(function (a, b) {
      if (rank[a.type] !== rank[b.type]) return rank[a.type] - rank[b.type];
      var da = a.day !== undefined ? a.day : a.week, db = b.day !== undefined ? b.day : b.week;
      return db - da;
    });
    return out;
  }

  /* 矩阵下钻：某门店×渠道的周分布与单日 Top3（受期间与类型影响） */
  function cellDetail(store, channel, f) {
    f = f || {};
    var p = f.period === undefined ? 'all' : f.period;
    var ty = f.type === undefined ? 'all' : f.type;
    var weeks = [];
    for (var w = 0; w < 4; w++) {
      var rows = DATA.rows.filter(function (r) { return r[1] === store && r[2] === channel && periodOf(r[0]) === w && (ty === 'all' || r[3] === ty); });
      weeks.push({ week: w, label: DATA.weeks[w].label, count: rows.length, highlight: p === w });
    }
    var byDay = {};
    DATA.rows.forEach(function (r) {
      if (r[1] !== store || r[2] !== channel) return;
      if (p !== 'all' && periodOf(r[0]) !== p) return;
      if (ty !== 'all' && r[3] !== ty) return;
      byDay[r[0]] = (byDay[r[0]] || 0) + 1;
    });
    var tops = Object.keys(byDay).map(function (k) { return { day: Number(k), count: byDay[k] }; })
      .sort(function (a, b) { return b.count - a.count || a.day - b.day; }).slice(0, 3);
    var total = DATA.rows.filter(function (r) {
      return r[1] === store && r[2] === channel && (p === 'all' || periodOf(r[0]) === p) && (ty === 'all' || r[3] === ty);
    }).length;
    return { weeks: weeks, topDays: tops, total: total };
  }

  /* 导出 CSV 字符串（含 BOM），列与 tickets.csv 相同 */
  function csvString(rows) {
    var head = 'ticket_id,date,store,channel,type,agent,response_min,resolve_min,fcr,escalated,csat';
    var body = rows.map(function (r) {
      return [r[10], '2026-11-' + String(r[0] + 1).padStart(2, '0'), DATA.stores[r[1]], DATA.channels[r[2]], DATA.types[r[3]], DATA.agents[r[4]], r[5], r[6], r[7], r[8], r[9]].join(',');
    });
    return '\ufeff' + head + '\n' + body.join('\n') + '\n';
  }

  function dateLabel(day) { return '11-' + String(day + 1).padStart(2, '0'); }
  function formatPct(x, digits) {
    if (x === null || x === undefined) return '—';
    return (x * 100).toFixed(digits === undefined ? 1 : digits) + '%';
  }
  function formatDelta(x) {
    if (x === null || x === undefined) return '—';
    return (x > 0 ? '+' : '') + (x * 100).toFixed(1) + '%';
  }
  function formatCsat(x) { return x === null || x === undefined ? '—' : x.toFixed(2); }

  return { DATA: DATA, RULES: R, filterRows: filterRows, stats: stats, percentile: percentile, kpi: kpi,
    weeklySeries: weeklySeries, matrix: matrix, channelShare: channelShare, typeShare: typeShare,
    agentTable: agentTable, anomalies: anomalies, cellDetail: cellDetail, csvString: csvString,
    dateLabel: dateLabel, formatPct: formatPct, formatDelta: formatDelta, formatCsat: formatCsat };
});
