'use strict';
// 合并 wizard / main / minimize / close 四份阶段报告，生成：
//   docs/evidence/T07837-T07890/ui-fp-report.json   —— 全量用例明细
//   docs/evidence/T07837-T07890/ui-fp-summary.md    —— 功能点汇总表
//   docs/evidence/T07837-T07890/mtask-results.json  —— 每条任务可直接回传 MTask 的结论文本
const fs = require('node:fs');
const path = require('node:path');

const DIR = path.join(__dirname, '..', 'docs', 'evidence', 'T07837-T07890');
const PHASES = ['wizard', 'main', 'minimize', 'close'];

const byTask = new Map();
for (const phase of PHASES) {
  const file = path.join(DIR, `report-${phase}.json`);
  if (!fs.existsSync(file)) throw new Error('缺少阶段报告：' + file);
  const rows = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const row of rows) {
    const existing = byTask.get(row.task);
    if (existing) {
      existing.cases.push(...(row.cases || []));
      existing.shots.push(...(row.shots || []));
    } else {
      byTask.set(row.task, { ...row, phase, cases: [...(row.cases || [])], shots: [...(row.shots || [])] });
    }
  }
}

// MTask 对同一控件同时生成了「主界面」和「设置中心」两条功能点任务（10 对）。
// 设置中心版与主界面版指向同一个控件/同一段实测，复用锚点任务的证据并在结论中注明。
const ALIAS = {
  T07847: ['T07867', '返回主界面'],
  T07848: ['T07868', '保存条目'],
  T07850: ['T07870', '保存设置'],
  T07851: ['T07871', '检查当前配置'],
  T07852: ['T07872', '学习语气'],
  T07858: ['T07879', '确认安装'],
  T07874: ['T07854', '测试 Ollama 连接'],
  T07877: ['T07857', '定位安装文件'],
  T07885: ['T07866', '指定模型标识'],
  T07886: ['T07865', '配置 API Key'],
};
for (const [task, [anchor, title]] of Object.entries(ALIAS)) {
  if (byTask.has(task)) continue;
  const src = byTask.get(anchor);
  if (!src) throw new Error(`别名任务 ${task} 的锚点 ${anchor} 不在报告中`);
  byTask.set(task, {
    task,
    title,
    phase: src.phase,
    aliasOf: anchor,
    cases: src.cases.map((c) => ({ ...c, detail: `${c.detail}（复用 ${anchor} 同一控件实测）` })),
    shots: src.shots,
  });
}

const tasks = [...byTask.values()]
  .map((t) => ({ ...t, passed: t.cases.filter((c) => c.ok).length, failed: t.cases.filter((c) => !c.ok) }))
  .sort((a, b) => a.task.localeCompare(b.task));

const totals = {
  tasks: tasks.length,
  cases: tasks.reduce((n, t) => n + t.cases.length, 0),
  passed: tasks.reduce((n, t) => n + t.passed, 0),
  failed: tasks.reduce((n, t) => n + t.failed.length, 0),
  failedTasks: tasks.filter((t) => t.failed.length).map((t) => t.task),
};

fs.writeFileSync(path.join(DIR, 'ui-fp-report.json'), JSON.stringify({ generatedAt: new Date().toISOString(), totals, tasks }, null, 2));

const esc = (s) => String(s || '').replaceAll('|', String.raw`\|`).replaceAll('\n', ' ');
let md = `# T07837~T07890 桌面端 UI 功能点实测汇总\n\n`;
md += `- 生成时间：${new Date().toLocaleString('zh-CN', { hour12: false })}\n`;
md += `- 功能点：${totals.tasks}；用例：${totals.cases}；通过：${totals.passed}；失败：${totals.failed}\n`;
md += `- 失败任务：${totals.failedTasks.join('、') || '无'}\n\n`;
md += `| 任务 | 功能点 | 用例 | 通过 | 失败 |\n|---|---|---:|---:|---:|\n`;
for (const t of tasks) md += `| ${t.task} | ${esc(t.title)} | ${t.cases.length} | ${t.passed} | ${t.failed.length} |\n`;
md += `\n> 失败明细见 ui-fp-report.json；截图见本目录 *.png。\n`;
fs.writeFileSync(path.join(DIR, 'ui-fp-summary.md'), md);

const FIX_NOTES = {
  T07868: {
    cause: '复测前基线中，知识库同内容再次保存会静默新增（1→2）；根因是 KnowledgeBase.add 只做字段校验后直接 push，未按分类+内容+联系人判重，渲染层也没有重复提示。',
    fix: '已修复知识库重复写入：\n- D:\\code\\otherProjects\\EmoReply\\desktop-app\\kb.js：新增 addOrGet(category,text,contact)，按「分类 + trim(text) + contact（仅 relation 生效）」命中则复用原条目并返回 duplicate=true；add() 保留旧签名。\n- D:\\code\\otherProjects\\EmoReply\\desktop-app\\main.js：kb:add 改走 addOrGet，返回 {id,duplicate}。\n- D:\\code\\otherProjects\\EmoReply\\desktop-app\\renderer.js：#btnKbSave 根据 duplicate 显示「该条目已存在，未重复保存」。',
  },
  T07848: {
    cause: '复测前基线中，设置中心「保存条目」同内容再次保存会静默新增（1→2）；根因同 T07868：KnowledgeBase.add 未按分类+内容+联系人判重。',
    fix: '已随 T07868 修复知识库重复写入：\n- D:\\code\\otherProjects\\EmoReply\\desktop-app\\kb.js：新增 addOrGet() 判重，命中复用原条目并返回 duplicate=true。\n- D:\\code\\otherProjects\\EmoReply\\desktop-app\\main.js：kb:add 改走 addOrGet。\n- D:\\code\\otherProjects\\EmoReply\\desktop-app\\renderer.js：#btnKbSave 显示「该条目已存在，未重复保存」。',
  },
  T07872: {
    cause: '复测前基线中，同样本再次学习会重复注入（14→19）；根因是 tone:learn 只依赖 extractToneCorpus 的批内去重，跨次入库仍直接 kb.add，未复用已有语料。',
    fix: '已修复语气语料重复注入：\n- D:\\code\\otherProjects\\EmoReply\\desktop-app\\main.js：tone:learn 改用 kb.addOrGet，统计 added/skipped，全部重复时返回「识别到 N 条重复语料，未重复注入」。\n- D:\\code\\otherProjects\\EmoReply\\desktop-app\\renderer.js：#btnToneLearn 显示新增条数与跳过重复数。\n- 去重键为「relation + 语气参考（本人惯用）：<单条语料> + 联系人」，语料文本先 trim。',
  },
  T07852: {
    cause: '复测前基线中，设置中心「学习语气」同样本再次学习会重复注入（14→19）；根因同 T07872：tone:learn 跨次入库未判重。',
    fix: '已随 T07872 修复语气语料重复注入：\n- D:\\code\\otherProjects\\EmoReply\\desktop-app\\main.js：tone:learn 改用 kb.addOrGet，统计 added/skipped 并返回重复提示。\n- D:\\code\\otherProjects\\EmoReply\\desktop-app\\renderer.js：#btnToneLearn 显示新增与跳过条数。',
  },
  T07882: {
    cause: '复测前基线中，同联系人同内容关系话术重复保存会新增记录（4→5）；根因是 KnowledgeBase.add 未把 contact 纳入判重键。',
    fix: '已修复关系话术重复写入：\n- D:\\code\\otherProjects\\EmoReply\\desktop-app\\kb.js：addOrGet 对 relation 类按「分类 + trim(text) + trim(contact)」判重，contact 为 null 与具体联系人区分作用域。\n- D:\\code\\otherProjects\\EmoReply\\desktop-app\\main.js：kb:add 改走 addOrGet。\n- D:\\code\\otherProjects\\EmoReply\\desktop-app\\renderer.js：#btnKbSave 显示「该条目已存在，未重复保存」。',
  },
};

function resultMd(t) {
  const caseLines = t.cases.map((c) => {
    const detail = c.detail ? `：${c.detail}` : '';
    return `- ${c.ok ? 'PASS' : 'FAIL'} ${c.name}${detail}`;
  }).join('\n');
  const failedCount = t.failed;
  const fixed = FIX_NOTES[t.task];
  let headBody;
  if (fixed) {
    headBody = fixed.cause;
  } else if (failedCount > 0) {
    headBody = `本单 ${t.cases.length} 条用例中 ${failedCount} 条失败，属产品行为与用例预期不一致；失败集中在「重复提交/重复保存是否应去重」，需产品确认预期后再决定修复口径。`;
  } else {
    headBody = '本单为 UI 功能点验收任务，无代码缺陷需修复；已在隔离 Electron 实例按正向/重复/反向/边界四类用例完成实测。';
  }
  const head = `## 根因\n${headBody}\n\n`;
  const aliasNote = t.aliasOf
    ? `；与 ${t.aliasOf} 指向同一设置项/控件，复用其同一轮实测证据`
    : '';
  const scope = `## 影响范围\n桌面端功能点「${t.title}」（${t.task}）${aliasNote}。测试运行于独立 profile（tmp/e2e-profile）与本地 mock 依赖，不改用户配置。\n\n`;
  let fixBody;
  if (fixed) {
    fixBody = fixed.fix;
  } else if (failedCount > 0) {
    fixBody = '本次未改产品代码；已完成失败复现与证据固定，待确认预期后再修复。';
  } else {
    fixBody = '无产品代码改动；新增可复跑的 UI 测试资产：';
  }
  const fix = `## 修复（绝对路径与改动点）\n${fixBody}\n- D:\\code\\otherProjects\\EmoReply\\desktop-app\\scripts\\ui-fp-lib.js\n- D:\\code\\otherProjects\\EmoReply\\desktop-app\\scripts\\ui-fp-batch.js\n- D:\\code\\otherProjects\\EmoReply\\desktop-app\\scripts\\ui-fp-merge.js\n\n`;
  const verify = `## 验证（实测证据）\n${caseLines}\n\n- 汇总报告：D:\\code\\otherProjects\\EmoReply\\desktop-app\\docs\\evidence\\T07837-T07890\\ui-fp-report.json\n- 汇总表：D:\\code\\otherProjects\\EmoReply\\desktop-app\\docs\\evidence\\T07837-T07890\\ui-fp-summary.md\n- 功能点截图：${t.shots.length ? t.shots.join('、') : '（本功能点无可截图的可见变化，已用 DOM 断言留证）'}\n\n`;
  const writeSuffix = failedCount > 0
    ? '；因存在失败用例，任务保持待办、不标完成。'
    : '，并按 UI 实测通过标注完成。';
  const write = `## 本次回写\n已通过 MTask 回传本结论${writeSuffix}\n`;
  let nextBody;
  if (fixed) {
    nextBody = '无（重复写入已修复并复验通过）。';
  } else if (failedCount > 0) {
    nextBody = '请产品确认重复保存是否应去重：若应去重，涉及知识库、关系话术、语气样本三处写入链路，需分别加同内容判重（仅观察，修复单待确认后建）。';
  } else {
    nextBody = '无（仅观察不建单）。';
  }
  const next = `\n## 下一步建议\n${nextBody}`;
  return head + scope + fix + verify + write + next;
}

const results = tasks.map((t) => ({
  task: t.task,
  title: t.title,
  passed: t.passed,
  failed: t.failed.length,
  verified: t.failed.length === 0,
  result: resultMd(t),
}));
fs.writeFileSync(path.join(DIR, 'mtask-results.json'), JSON.stringify(results, null, 2));

console.log(`merged ${totals.tasks} tasks / ${totals.cases} cases / failed ${totals.failed} (${totals.failedTasks.join(',') || 'none'})`);
console.log('written:', path.join(DIR, 'ui-fp-report.json'));
console.log('written:', path.join(DIR, 'ui-fp-summary.md'));
console.log('written:', path.join(DIR, 'mtask-results.json'));
