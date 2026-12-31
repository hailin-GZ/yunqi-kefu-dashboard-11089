# 云栖民宿集团 · 客服工单看板（数据看板 · 客服工单 · 专家）

一道「客服工单」场景的可交互数据看板任务：给定逐单工单明细与门店周服务目标，用纯前端代码交付一个能筛选、联动、下钻并给出可核对数字的看板。

## 四件套

| 部分 | 文件 | 说明 |
|---|---|---|
| ① 原始需求 | `brief.md` | 三轮需求：切片与核心指标 → 环比/矩阵下钻/目标边界 → 异常/导出/可用性，15 条编号要求 + 统一口径 + 验收要求 |
| ② 输入素材 | `data/tickets.csv`（1,120 行）、`data/targets.csv`（16 行）、`data/gen.cjs`（固定种子生成器） | 2026-11-01~11-28；4 门店 × 4 渠道 × 4 类型 × 8 坐席 |
| ③ 参考成品 | `index.html` + `core.js` + `data/data.js`（或单文件 `standalone.html`） | 原生 HTML/CSS/JS + 内联 SVG 图表，零依赖、零网络请求，断网双击可用 |
| ④ 验收 rubric | `rubric.md` | 视觉 V1–V8、功能 F1–F12、定量 Q1–Q14、交付 D1–D6，全部是/否判定 |

辅助：`check.cjs`（业务断言 141 项）、`verify.cjs`（独立复算 254 项）、`evidence/`（测试输出与页面交互自检）。

## 运行

双击 `index.html`（或 `standalone.html`）即可。自动核对（本目录，Node 18+，零依赖）：

```sh
node check.cjs     # 141 项业务断言
node verify.cjs    # 254 项独立复算（不调用业务函数，直接读 CSV）
node evidence/ui-test.cjs   # 50 项页面交互自检（需要 jsdom）
```

## 需求 → 实现 → 测试

| 需求 | 实现 | 核对 |
|---|---|---|
| 1 筛选条与重置 | `index.html` 分段按钮 + 四个 select + `resetBtn` | `ui-test.cjs` |
| 2 七张 KPI | `core.js` `kpi()`；`index.html` `renderKpis()` | Q1–Q3 |
| 3 周柱状图 + 目标线 | `core.js` `weeklySeries()`；`renderWeekChart()`（内联 SVG） | Q4；`ui-test.cjs` |
| 4 渠道构成 + 分组条形 | `core.js` `channelShare()`；`renderChannelBars()/renderGroupBars()` | Q10；`ui-test.cjs` |
| 5 坐席负载 | `core.js` `agentTable()`；`renderAgentBars()` | Q9 |
| 6 明细表排序分页 | `sortedRows()/renderDetail()`（20 行/页，56 页） | Q14；`ui-test.cjs` |
| 7 口径说明 | `#scopeNote` | `ui-test.cjs` |
| 8 环比 | `core.js` `kpi()`（`prevFilter`/`pctDelta`） | Q5–Q7 |
| 9 矩阵（只受期间/类型影响） | `core.js` `matrix()` | `check.cjs` 第 7 组 |
| 10 下钻抽屉 + Esc 回焦 | `core.js` `cellDetail()`；`openCell()/closeDrawer()` | Q12；`ui-test.cjs` |
| 11 目标边界（渠道/类型/坐席筛选→「—」） | `kpi()` / `weeklySeries()` 的 `fullScope` 判断 | `check.cjs` 第 4 组 |
| 12 异常提示 | `core.js` `anomalies()` | Q13 |
| 13 导出 CSV | `core.js` `csvString()`（BOM 头）+ `exportCsv()` | `ui-test.cjs`、`verify.cjs` 第 10 组 |
| 14 键盘/响应式 | CSS 媒体查询 + `aria-pressed`/`aria-sort` + 焦点管理 | V1–V8 |
| 15 两套测试 | `check.cjs`、`verify.cjs` | D2、D3 |

## 关键数字（本机实跑，与 rubric 一致）

- 全量：工单 1,120；响应 P50 8 分钟、P90 21 分钟；首次解决率 71.4%（800 条）；升级率 5.6%（63 条）；平均满意度 4.43（总分 4,964）；目标 1,170 单；达成率 95.7%；环比 −5.2%（后两周 545 vs 前两周 575）。
- 周工单量：W1 281（目标 290，96.9%）→ W2 294（300，98.0%，环比 +4.6%）→ W3 265（270，98.1%，环比 −9.9%）→ W4 280（310，90.3%，环比 +5.7%）。
- 门店全月：岭上 308/300（102.7%）、湖畔 252/270（93.3%）、溪谷 204/220（92.7%）、温泉 356/380（93.7%）。
- 渠道：电话 419、微信 406、OTA 216、门铃 79；类型：入住 378、设施 322、退改 274、投诉 146。
- 坐席（降序）：沈晓岚 195、陆则明 143、顾一凡 140、何嘉树 133、白若彤 133、孟星辰 131、苏婉清 128、郑元朗 117；人均解决量 140 单。
- 异常 6 条：湖畔 11-25 响应 P50 42 分钟；溪谷 11-16 响应 P50 45 分钟；温泉 11-10 平均满意度 1.33；温泉 W4 80.9%；湖畔 W2 81.3%；溪谷 W1 72.9%。

## 测试输出

```text
$ node check.cjs
141 checks passed

$ node verify.cjs
CSV rows verified: 1120, groups cross-checked: 80, matrix cells: 32
254 independent checks passed

$ node evidence/ui-test.cjs
50 项 ok
UI TEST PASSED
```

原始输出见 `evidence/tests.txt`、`evidence/ui-test.txt`。

## 独立复算怎么做的

`verify.cjs` 只读 `data/tickets.csv`、`data/targets.csv`，自己解析、自己聚合（不调用 `core.js` 的 `filterRows/kpi/matrix/anomalies/csvString/...`），然后与 `core.js` 的结果逐项比对：1,120 行 CSV 与 `data.js` 逐字段一致；4×4×4 = 64 个门店×渠道×类型组合 + 16 个门店周；矩阵 16 格 × 2 组筛选；渠道/类型/坐席构成与百分位；异常集合；周环比与半期环比；下钻单元四周工单量与 Top3 日期；导出 CSV 与流水逐行一致。

## 来源与授权

- 品牌、门店、坐席、工单、目标、异常均为本项目用固定种子（20261101）生成的虚构数据，不来自任何真实企业或经营记录，不含个人信息。
- 无第三方代码、字体、图片或数据；图表为手写内联 SVG，样式为原生 CSS。
- 授权：允许用于 AI 模型训练、评测、改写与再加工。

## 已知边界

- 导出为当前筛选范围的明细行 CSV（不聚合）；下载能力取决于浏览器。
- 矩阵固定展示全部门店 × 渠道，只受期间与类型筛选影响（需求第 9 条约定）。
- 目标只按门店 × 周设定，按渠道、类型或坐席筛选时不计算达成率。
- 满意度均值保留 2 位小数展示，内部使用未取整的分数进行异常判定。
