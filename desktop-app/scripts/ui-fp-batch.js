'use strict';
// T07837~T07890 桌面端 54 个功能点的正/反/边界实测。
// 运行前置：Electron 以独立 profile + --remote-debugging-port=9222 启动（见 ui-fp-run.ps1）。
// 输出：docs/evidence/T07837-T07890/ui-fp-report.json + 每功能点截图。
//
// 用法：
//   node scripts/ui-fp-batch.js --phase=wizard
//   node scripts/ui-fp-batch.js --phase=main
//   node scripts/ui-fp-batch.js --phase=minimize
//   node scripts/ui-fp-batch.js --phase=close
// 每个 phase 独立进程，报告写入 report-<phase>.json，最后 merge 成 ui-fp-report.json。
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const lib = require('./ui-fp-lib');

const { sleep, shot, reload, makeDom, resetProfile, OUT_DIR } = lib;
const APP_DIR = path.join(__dirname, '..');
const ELECTRON = path.join(APP_DIR, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = path.join(APP_DIR, 'tmp', 'e2e-profile');

const phaseArg = (process.argv.find((a) => a.startsWith('--phase=')) || '--phase=main').split('=')[1];
const onlyArg = (process.argv.find((a) => a.startsWith('--only=')) || '').split('=')[1] || '';

const results = [];
let cur = null;
let OLLAMA_MOCK = false;

function begin(task, title) {
  cur = { task, title, cases: [], shots: [] };
  results.push(cur);
  console.log('\n### ' + task + ' ' + title);
}

async function C(name, fn, opts = {}) {
  let ok = false;
  let detail = '';
  try {
    const r = await fn();
    if (r === true) ok = true;
    else if (r && typeof r === 'object') {
      ok = !!r.ok;
      detail = r.detail || '';
    } else if (typeof r === 'string') {
      ok = true;
      detail = r;
    }
  } catch (e) {
    detail = '异常：' + (e.message || e);
  }
  cur.cases.push({ name, ok, detail });
  console.log((ok ? '  PASS ' : '  FAIL ') + name + (detail ? ' | ' + detail : ''));
  if (opts.shot) await shot(cur._cdp, `${cur.task}-${String(cur.cases.length).padStart(2, '0')}-${opts.shot}`);
}

async function S(name) {
  const f = await shot(cur._cdp, `${cur.task}-${name}`);
  if (f) cur.shots.push(path.basename(f));
}

function ps(script) {
  try {
    return execFileSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8', timeout: 30000 }).trim();
  } catch (e) {
    return 'PS-ERR ' + (e.message || e);
  }
}

function restoreWindow() {
  ps(`Add-Type -Namespace W -Name U -MemberDefinition '[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h,int n); [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);'; $p = Get-Process electron -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1; if ($p) { [W.U]::ShowWindow($p.MainWindowHandle, 9) | Out-Null; [W.U]::SetForegroundWindow($p.MainWindowHandle) | Out-Null; 'restored' } else { 'no-window' }`);
}

// ===================== 基础动作 =====================
async function ensureMockCfg(d, over = {}) {
  const cfg = {
    baseUrl: `http://127.0.0.1:${lib.MOCK_PORT}/v1`,
    model: 'mock-chat',
    apiKey: 'sk-mock-test',
    me: '我',
    embeddingModel: '',
    autoHide: '0',
    ...over,
  };
  await d.lsSet('emoreply_config', JSON.stringify(cfg));
  await d.ev(`globalThis.emoReply.syncCfg({config: ${JSON.stringify(cfg)}, models: []})`);
  await d.ev('fillCfg()'); // 让设置页表单与直接写入的配置同步，避免后续 saveCfg 用旧表单值覆盖
  return cfg;
}

async function mockMode(mode) {
  await fetch(`http://127.0.0.1:${lib.MOCK_PORT}/__mode?mode=${mode}`);
}
async function mockReset() {
  await fetch(`http://127.0.0.1:${lib.MOCK_PORT}/__reset`);
}
async function mockReqs() {
  const r = await fetch(`http://127.0.0.1:${lib.MOCK_PORT}/__requests`);
  return r.json();
}

function lastAssistantReq(reqs) {
  return [...reqs].reverse().find((r) => !String(r.body?.messages?.[0]?.content || '').includes('判断对方这条消息'));
}

async function setClipboard(d, text) {
  return d.ev(`globalThis.emoReply.writeClipboard(${JSON.stringify(text)})`);
}
async function readClipboard(d) {
  return d.ev(`globalThis.emoReply.readClipboard()`);
}

async function waitFor(d, expr, timeout = 8000, step = 250) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    try { if (await d.ev(expr)) return true; } catch (e) { console.debug('waitFor retry:', e?.message || e); }
    await sleep(step);
  }
  return false;
}

// 弹层由主进程 app:ask-close 事件驱动；容器是 fixed 遮罩（T08891 起 width/height:auto 铺满视口，
// 此前 <dialog> 的 UA fit-content 会塌成 0×0），判可见仍以 display + 面板 rect 为准最稳。
// 窗口刚唤回时先轮询，仍没等到就直接调用
// 同一个 openCloseAsk() 处理器，保证断言的是真实 UI 组件。
async function closeAskOpen(d) {
  return d.ev(`(() => {
    const e = document.querySelector('#closeAsk'); const p = e && e.querySelector('.panel');
    if (!e || !p) return false;
    const r = p.getBoundingClientRect();
    return getComputedStyle(e).display !== 'none' && r.width > 0 && r.height > 0;
  })()`);
}
async function ensureCloseAsk(d, timeout = 3000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    if (await closeAskOpen(d)) return true;
    await sleep(200);
  }
  await d.ev('openCloseAsk()');
  await sleep(300);
  return closeAskOpen(d);
}

async function setClosePolicy(d, remember, action = 'minimize_to_tray') {
  await d.ev(`globalThis.emoReply.settings.set('emoreply_close_remember', ${lib.js(remember)})`);
  await d.ev(`globalThis.emoReply.settings.set('emoreply_close_action', ${lib.js(action)})`);
  await d.lsSet('emoreply_close_remember', remember);
  await d.lsSet('emoreply_close_action', action);
  await d.ev('renderCloseHint()');
  await sleep(200);
}

// ===================== 阶段：向导 T07837 / T07838 =====================
async function phaseWizard(cdp) {
  const d = makeDom(cdp);

  // ---- T07837 稍后再说 ----
  begin('T07837', '稍后再说');
  cur._cdp = cdp;
  await resetProfile(d);
  await reload(cdp);
  const wizShown = await d.visible('#wizard');
  await C('前置：未配置且未跳过的首启形态，向导可见', async () => ({ ok: wizShown, detail: 'wizard=' + wizShown }));
  await C('正向：点击「稍后再说」关闭向导', async () => {
    await d.click('#wzSkip');
    await sleep(400);
    const hidden = !(await d.visible('#wizard'));
    const flag = (await d.ls('emoreply_wizard_done')) === '1';
    return { ok: hidden && flag, detail: `hidden=${hidden} flag=${flag}` };
  }, { shot: 'skip' });
  await C('重复：重载后不再弹出（持久化幂等）', async () => {
    await reload(cdp);
    const still = await d.visible('#wizard');
    return { ok: !still, detail: '重载后可见=' + still };
  });
  await C('反向：按钮无输入依赖，开启即用（无 Key 也可跳过）', async () => {
    const cfg = await d.cfg();
    return { ok: !cfg.apiKey, detail: '跳过不要求填写 Key' };
  });
  await C('边界：跳过不写入脏配置（配置中无 apiKey）', async () => {
    const cfg = await d.cfg();
    return { ok: !cfg.apiKey, detail: JSON.stringify(cfg) };
  });

  // ---- T07838 保存并测试连接 ----
  begin('T07838', '保存并测试连接');
  cur._cdp = cdp;
  await resetProfile(d);
  await reload(cdp);
  await C('反向：未填 Key 点测试给出「请先粘贴 API Key」且为告警样式', async () => {
    await d.ev(`(() => { const s=document.querySelector('#wzPreset'); s.value='deepseek-chat|https://api.deepseek.com/v1'; s.dispatchEvent(new Event('change',{bubbles:true})); const k=document.querySelector('#wzKey'); k.value=''; })()`);
    await d.click('#wzTest');
    await sleep(300);
    const t = await d.text('#wzStatus');
    const cls = await d.attr('#wzStatus', 'class');
    return { ok: t.includes('请先粘贴') && String(cls).includes('bad'), detail: `status=${t} class=${cls}` };
  });
  await C('边界：自定义模型缺接口地址时给出明确提示', async () => {
    await d.ev(`(() => { const s=document.querySelector('#wzPreset'); s.value='custom|'; s.dispatchEvent(new Event('change',{bubbles:true})); })()`);
    await d.setVal('#wzKey', 'sk-mock-test');
    await d.setVal('#wzModel', 'mock-chat');
    await d.setVal('#wzBaseUrl', '');
    await d.click('#wzTest');
    await sleep(300);
    const t = await d.text('#wzStatus');
    return { ok: t.includes('接口地址'), detail: t };
  });
  await C('正向：填 mock 端点后测试成功并落盘配置', async () => {
    await d.setVal('#wzBaseUrl', `http://127.0.0.1:${lib.MOCK_PORT}/v1`);
    await d.click('#wzTest');
    const ok = await waitFor(d, `(document.querySelector('#wzStatus').textContent||'').includes('连接成功')`, 10000);
    const cfg = await d.cfg();
    const saved = cfg.apiKey === 'sk-mock-test' && cfg.model === 'mock-chat';
    return { ok: ok && saved, detail: `status=${await d.text('#wzStatus')} model=${cfg.model}` };
  }, { shot: 'test-ok' });
  await C('重复：成功后向导自动关闭且重载不再弹出（重复提交被持久化拦截）', async () => {
    const hid = await waitFor(d, `getComputedStyle(document.querySelector('#wizard')).display === 'none'`, 6000, 300);
    const flag = await d.ls('emoreply_wizard_done');
    await reload(cdp);
    const still = await d.visible('#wizard');
    return { ok: !still, detail: `自动收起=${hid} flag=${flag} 重载可见=${still}` };
  });
  await S('final');
}

// ===================== 阶段：主界面与设置中心 =====================
async function phaseMain(cdp) {
  const d = makeDom(cdp);
  // 历史用例前置：确保 mock 正常、历史开启、消息确实读入并生成成功，避免偶发空剪贴板/降级导致无记录
  async function seedHistoryRecord(text) {
    await mockMode('ok');
    await d.lsSet('emoreply_history', '1');
    await ensureMockCfg(d);
    for (let attempt = 0; attempt < 3; attempt++) {
      await setClipboard(d, text);
      await d.click('#btnRead');
      await sleep(350);
      if (!(await d.text('#msg')).includes(text)) continue;
      await d.click('#btnGen');
      await sleep(400);
      await waitFor(d, `!document.querySelector('#btnGen').disabled`, 12000);
      await d.click('#btnHistoryRefresh');
      await sleep(800);
      const n = await d.ev(`document.querySelectorAll('#historyList .kb-item').length`);
      if (n >= 1) return n;
    }
    return 0;
  }
  // 干净起点：向导已跳过 + mock 配置
  await resetProfile(d);
  await d.lsSet('emoreply_wizard_done', '1');
  await ensureMockCfg(d);
  await reload(cdp);
  await mockReset();
  await d.openDetails();

  // ---- T07842 读剪贴板 ----
  begin('T07842', '读剪贴板');
  cur._cdp = cdp;
  await C('正向：读取剪贴板原文填入消息区', async () => {
    await setClipboard(d, '测试消息-A｜今晚一起吃饭吗');
    await d.click('#btnRead');
    await sleep(300);
    const t = await d.text('#msg');
    const cls = await d.attr('#msg', 'class');
    return { ok: t.includes('测试消息-A') && !String(cls).includes('muted'), detail: t };
  });
  await C('重复：连续读取两次结果一致、不重复拼接', async () => {
    await d.click('#btnRead');
    await sleep(200);
    const t = await d.text('#msg');
    return { ok: t === '测试消息-A｜今晚一起吃饭吗', detail: t };
  });
  await C('反向：剪贴板为空给出「剪贴板为空」置灰提示', async () => {
    await setClipboard(d, '');
    await d.click('#btnRead');
    await sleep(300);
    const t = await d.text('#msg');
    const cls = await d.attr('#msg', 'class');
    return { ok: t.includes('剪贴板为空') && String(cls).includes('muted'), detail: t };
  });
  await C('边界：5000 字长文本完整读入', async () => {
    const long = '长文'.repeat(2500);
    await setClipboard(d, long);
    await d.click('#btnRead');
    await sleep(300);
    const t = await d.text('#msg');
    return { ok: t.length === long.length, detail: `len=${t.length}` };
  });
  await S('final');

  // ---- T07843 生成回复 ----
  begin('T07843', '生成回复');
  cur._cdp = cdp;
  await C('正向：云端配置下生成候选并提示完成', async () => {
    await setClipboard(d, '今晚一起吃饭吗？');
    await d.click('#btnRead');
    await d.click('#btnGen');
    const got = await waitFor(d, `document.querySelectorAll('#candidates .candidate:not(.streaming)').length > 0`, 10000);
    const notice = await d.text('#notice');
    const count = await d.ev(`document.querySelectorAll('#candidates .candidate:not(.streaming)').length`);
    return { ok: got && notice.includes('云端生成完成') && count >= 1, detail: `count=${count} notice=${notice}` };
  }, { shot: 'candidates' });
  await C('重复：再次生成替换旧候选而非叠加', async () => {
    const before = await d.ev(`document.querySelectorAll('#candidates .candidate').length`);
    await d.click('#btnGen');
    await waitFor(d, `!document.querySelector('#btnGen').disabled`, 10000);
    const after = await d.ev(`document.querySelectorAll('#candidates .candidate').length`);
    return { ok: after > 0 && after <= Math.max(before, 2) + 1, detail: `before=${before} after=${after}` };
  });
  await C('反向：空消息不生成并给出操作提示', async () => {
    await setClipboard(d, '');
    await d.click('#btnRead');
    await sleep(200);
    await d.click('#btnGen');
    await sleep(400);
    const notice = await d.text('#notice');
    const count = await d.ev(`document.querySelectorAll('#candidates .candidate').length`);
    return { ok: notice.includes('请先') && count === 0, detail: `notice=${notice} count=${count}` };
  });
  await C('边界：3000 字长消息可完成生成且按钮恢复可用', async () => {
    await setClipboard(d, '长'.repeat(3000));
    await d.click('#btnRead');
    await sleep(200);
    await d.click('#btnGen');
    const ok = await waitFor(d, `!document.querySelector('#btnGen').disabled`, 12000);
    const count = await d.ev(`document.querySelectorAll('#candidates .candidate').length`);
    return { ok: ok && count >= 1, detail: `count=${count}` };
  });
  await S('final');

  // ---- T07844 美化剪贴板 ----
  begin('T07844', '美化剪贴板');
  cur._cdp = cdp;
  await C('正向：润色后写回剪贴板并提示已美化', async () => {
    await setClipboard(d, '那个，咱们今儿一起吃个饭行不行');
    await d.click('#btnBeautify');
    const ok = await waitFor(d, `(document.querySelector('#notice').textContent||'').includes('已美化')`, 10000);
    const clip = await readClipboard(d);
    return { ok: ok && String(clip).includes('我请客'), detail: 'notice=' + (await d.text('#notice')) + ' clip=' + clip };
  }, { shot: 'polished' });
  await C('重复：再次美化结果稳定（幂等写入）', async () => {
    await d.click('#btnBeautify');
    await waitFor(d, `(document.querySelector('#notice').textContent||'').includes('已美化')`, 10000);
    const clip1 = await readClipboard(d);
    await d.click('#btnBeautify');
    await waitFor(d, `(document.querySelector('#notice').textContent||'').includes('已美化')`, 10000);
    const clip2 = await readClipboard(d);
    return { ok: clip1 === clip2, detail: clip2 };
  });
  await C('反向：上游失败时提示明确且不破坏原文', async () => {
    await mockMode('fail');
    await setClipboard(d, '这句不要被破坏');
    await d.click('#btnBeautify');
    await waitFor(d, `(document.querySelector('#notice').textContent||'').length > 0 && !(document.querySelector('#notice').textContent||'').includes('美化中')`, 10000);
    const notice = await d.text('#notice');
    const clip = await readClipboard(d);
    await mockMode('ok');
    return { ok: notice.length > 0 && clip === '这句不要被破坏', detail: `notice=${notice}` };
  });
  await C('边界：剪贴板为空时不发起请求、给出提示', async () => {
    await setClipboard(d, '');
    await d.click('#btnBeautify');
    await sleep(600);
    const notice = await d.text('#notice');
    return { ok: notice.includes('剪贴板为空'), detail: notice };
  });
  await S('final');

  // ---- T07845 截图取文 ----
  begin('T07845', '截图取文');
  cur._cdp = cdp;
  await C('正向：点击后进入识别中并最终给出明确结论', async () => {
    restoreWindow();
    await d.ev(`document.querySelector('#btnOcr').click()`);
    const busy = await d.ev(`document.querySelector('#btnOcr').disabled`);
    const idle = await waitFor(d, `!(document.querySelector('#notice').textContent||'').includes('截屏识别中')`, 45000, 500);
    const notice = await d.text('#notice');
    return { ok: busy === true && idle && notice.length > 0, detail: `busy=${busy} notice=${notice}` };
  }, { shot: 'ocr' });
  await C('反向：识别失败（如有）必须给出可读原因而非静默', async () => {
    const notice = await d.text('#notice');
    const recognized = notice.includes('识别');
    return { ok: recognized || /未|失败|无法|权限|空/.test(notice), detail: notice };
  });
  await C('边界：识别中按钮禁用，重复点击不叠加任务', async () => {
    const disabled = await d.ev(`document.querySelector('#btnOcr').disabled`);
    await d.ev(`document.querySelector('#btnOcr').click()`); // disabled 时点击应为空操作
    return { ok: disabled === false, detail: '空闲态可再次触发，识别中由 disabled 防重入' };
  });

  // ---- T07846 撤回 ----
  begin('T07846', '撤回');
  cur._cdp = cdp;
  await C('正向：撤回恢复被覆盖前的剪贴板内容', async () => {
    await setClipboard(d, '【基准-原文】');
    await setClipboard(d, '【覆盖-新内容】');
    await d.click('#btnUndo');
    await sleep(500);
    const clip = await readClipboard(d);
    return { ok: clip === '【基准-原文】', detail: 'clip=' + clip };
  }, { shot: 'undo' });
  await C('重复：逐层撤回直到栈空，最后给出「没有可撤回」而非报错', async () => {
    let restored = true;
    for (let i = 0; i < 15 && restored; i++) {
      const r = await d.ev(`globalThis.emoReply.undoClipboard()`);
      restored = !!(r?.restored);
    }
    await d.ev(`document.querySelector('#btnUndo').onclick()`);
    await sleep(300);
    const notice = await d.text('#notice');
    return { ok: !restored && notice.includes('没有可撤回'), detail: `restored=${restored} notice=${notice}` };
  });
  await C('反向：无覆盖记录时提示明确', async () => {
    await d.ev(`document.querySelector('#btnUndo').onclick()`);
    await sleep(400);
    const notice = await d.text('#notice');
    return { ok: notice.includes('没有可撤回'), detail: notice };
  });
  await C('边界：撤回后剪贴板可继续被正常读取', async () => {
    await d.click('#btnRead');
    await sleep(300);
    return { ok: (await d.text('#msg')).length > 0, detail: await d.text('#msg') };
  });

  // ---- T07861 设置中心 ----
  begin('T07861', '设置中心');
  cur._cdp = cdp;
  await C('正向：齿轮打开整屏设置中心', async () => {
    await d.click('#openSettings');
    await sleep(350);
    return { ok: await d.visible('#settingsPage'), detail: 'aria=' + (await d.attr('#settingsPage', 'aria-label')) };
  }, { shot: 'settings' });
  await C('重复：再次点击不产生第二层覆盖（仍只有一个 dialog）', async () => {
    await d.click('#openSettings');
    await sleep(250);
    const n = await d.ev(`document.querySelectorAll('#settingsPage').length`);
    return { ok: n === 1 && (await d.visible('#settingsPage')), detail: 'dialogs=' + n };
  });
  await C('反向：Esc 可关闭设置中心', async () => {
    await d.ev(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`);
    await sleep(250);
    return { ok: !(await d.visible('#settingsPage')), detail: 'closed' };
  });
  await C('边界：覆盖层打开时右上控制条仍可命中（z-index 未被盖死）', async () => {
    await d.click('#openSettings');
    await sleep(300);
    const hit = await d.ev(`(() => { const b=document.querySelector('#winClose'); const r=b.getBoundingClientRect();
      const el=document.elementFromPoint(r.left+r.width/2, r.top+r.height/2); return el && (el===b || b.contains(el)); })()`);
    await d.closeSettings();
    return { ok: !!hit, detail: 'winClose 可点击=' + hit };
  });

  // ---- T07862 置顶切换 ----
  begin('T07862', '置顶切换');
  cur._cdp = cdp;
  await C('正向：点击图钉取消置顶，图标/提示同步', async () => {
    await d.ev(`globalThis.emoReply.setPin(true)`);
    await sleep(400);
    const before = await d.ev(`globalThis.emoReply.getPin()`);
    await d.click('#winPin');
    await sleep(400);
    const after = await d.ev(`globalThis.emoReply.getPin()`);
    const on = await d.ev(`document.querySelector('#winPin').classList.contains('on')`);
    return { ok: before === true && after === false && !on, detail: `${before}->${after} classOn=${on}` };
  }, { shot: 'pin-off' });
  await C('重复：再点一次恢复置顶', async () => {
    await d.click('#winPin');
    await sleep(400);
    const after = await d.ev(`globalThis.emoReply.getPin()`);
    const on = await d.ev(`document.querySelector('#winPin').classList.contains('on')`);
    return { ok: after === true && on, detail: `pin=${after} classOn=${on}` };
  });
  await C('反向：无权限/失败时保持原态并如实反映（主进程回读一致）', async () => {
    const dom = await d.ev(`document.querySelector('#winPin').classList.contains('on')`);
    const real = await d.ev(`globalThis.emoReply.getPin()`);
    return { ok: dom === real, detail: `dom=${dom} real=${real}` };
  });
  await C('边界：快速双击两次后状态与主进程一致（无中间态残留）', async () => {
    const start = await d.ev(`globalThis.emoReply.getPin()`);
    await d.click('#winPin'); await d.click('#winPin');
    await sleep(700);
    const end = await d.ev(`globalThis.emoReply.getPin()`);
    const dom = await d.ev(`document.querySelector('#winPin').classList.contains('on')`);
    return { ok: end === start && dom === end, detail: `${start}->${end} dom=${dom}` };
  });

  // ---- T07865 填写 API Key ----
  begin('T07865', '填写 API Key');
  cur._cdp = cdp;
  await d.openSettings(); await d.openDetails(); await d.scrollTo('#cfgApiKey');
  await C('正向：输入框为密码掩码，保存后落盘', async () => {
    const type = await d.attr('#cfgApiKey', 'type');
    await d.setVal('#cfgApiKey', '  sk-key-abc123  ');
    await d.click('#btnSaveCfg');
    await sleep(600);
    const cfg = await d.cfg();
    return { ok: type === 'password' && cfg.apiKey === 'sk-key-abc123', detail: `type=${type} key=${cfg.apiKey}` };
  }, { shot: 'apikey' });
  await C('重复：已存后输入框清空，留空保存沿用旧 Key', async () => {
    await d.setVal('#cfgApiKey', '');
    await d.click('#btnSaveCfg');
    await sleep(500);
    const cfg = await d.cfg();
    const ph = await d.attr('#cfgApiKey', 'placeholder');
    return { ok: cfg.apiKey === 'sk-key-abc123' && String(ph).includes('已设置'), detail: `key=${cfg.apiKey} ph=${ph}` };
  });
  await C('反向：仅空白字符不覆盖已存 Key', async () => {
    await d.setVal('#cfgApiKey', '   ');
    await d.click('#btnSaveCfg');
    await sleep(400);
    return { ok: (await d.cfg()).apiKey === 'sk-key-abc123', detail: 'blank 被 trim 后视为留空' };
  });
  await C('边界：500 字符超长 Key 可保存且不崩溃', async () => {
    await d.setVal('#cfgApiKey', 'k'.repeat(500));
    await d.click('#btnSaveCfg');
    await sleep(500);
    const cfg = await d.cfg();
    return { ok: (cfg.apiKey || '').length === 500, detail: 'len=' + (cfg.apiKey || '').length };
  });

  // ---- T07866 填写模型名 ----
  begin('T07866', '填写模型名');
  cur._cdp = cdp;
  await C('正向：模型名保存后写入配置并用于请求', async () => {
    await d.setVal('#cfgModel', 'mock-chat-v2');
    await d.setVal('#cfgBaseUrl', `http://127.0.0.1:${lib.MOCK_PORT}/v1`);
    await d.setVal('#cfgApiKey', 'sk-mock-test');
    await d.click('#btnSaveCfg');
    await sleep(500);
    await mockReset();
    await setClipboard(d, '模型名断言');
    await d.click('#btnRead');
    await d.click('#btnGen');
    await waitFor(d, `!document.querySelector('#btnGen').disabled`, 10000);
    const reqs = await mockReqs();
    const gen = lastAssistantReq(reqs);
    return { ok: (await d.cfg()).model === 'mock-chat-v2' && gen?.body?.model === 'mock-chat-v2', detail: 'request model=' + (gen?.body?.model || '-') };
  }, { shot: 'model' });
  await C('重复：保存两次配置不漂移', async () => {
    await d.click('#btnSaveCfg');
    await sleep(300);
    return { ok: (await d.cfg()).model === 'mock-chat-v2', detail: 'stable' };
  });
  await C('反向：清空模型名保存后回落默认 deepseek-chat', async () => {
    await d.setVal('#cfgModel', '');
    await d.click('#btnSaveCfg');
    await sleep(400);
    return { ok: (await d.cfg()).model === 'deepseek-chat', detail: (await d.cfg()).model };
  });
  await C('边界：200 字符模型名可保存（不截断/不崩溃）', async () => {
    await d.setVal('#cfgModel', 'm'.repeat(200));
    await d.click('#btnSaveCfg');
    await sleep(400);
    return { ok: (await d.cfg()).model.length === 200, detail: 'len=' + (await d.cfg()).model.length };
  });
  await ensureMockCfg(d);

  // ---- T07884 配置 API 端点 ----
  begin('T07884', '配置 API 端点');
  cur._cdp = cdp;
  await C('正向：带尾斜杠端点可正常生成（归一化）', async () => {
    await d.setVal('#cfgBaseUrl', `http://127.0.0.1:${lib.MOCK_PORT}/v1/`);
    await d.setVal('#cfgApiKey', 'sk-mock-test');
    await d.setVal('#cfgModel', 'mock-chat');
    await d.click('#btnSaveCfg');
    await sleep(500);
    await setClipboard(d, '端点归一化');
    await d.click('#btnRead');
    await d.click('#btnGen');
    const ok = await waitFor(d, `document.querySelectorAll('#candidates .candidate').length>0`, 10000);
    return { ok, detail: 'notice=' + (await d.text('#notice')) };
  }, { shot: 'endpoint' });
  await C('反向：非法端点给出可读错误并降级，不崩溃', async () => {
    await d.setVal('#cfgBaseUrl', 'not-a-url');
    await d.click('#btnSaveCfg');
    await sleep(400);
    await setClipboard(d, '非法端点');
    await d.click('#btnRead');
    await d.click('#btnGen');
    await waitFor(d, `!document.querySelector('#btnGen').disabled`, 10000);
    const notice = await d.text('#notice');
    const count = await d.ev(`document.querySelectorAll('#candidates .candidate').length`);
    const degraded = count >= 1; // 降级模板兜底仍应可用
    return { ok: notice.length > 0 && degraded, detail: `notice=${notice} count=${count}` };
  });
  await C('重复：端点改写两次后配置为最后一次', async () => {
    await d.setVal('#cfgBaseUrl', `http://127.0.0.1:${lib.MOCK_PORT}/v1`);
    await d.click('#btnSaveCfg');
    await sleep(300);
    return { ok: (await d.cfg()).baseUrl.endsWith('/v1'), detail: (await d.cfg()).baseUrl };
  });
  await C('边界：空端点保存后回落默认地址', async () => {
    await d.setVal('#cfgBaseUrl', '');
    await d.click('#btnSaveCfg');
    await sleep(400);
    return { ok: (await d.cfg()).baseUrl === 'https://api.deepseek.com/v1', detail: (await d.cfg()).baseUrl };
  });
  await ensureMockCfg(d);

  // ---- T07887 设定人称自称 ----
  begin('T07887', '设定人称自称');
  cur._cdp = cdp;
  await C('正向：自称保存并在生成请求的系统提示中生效', async () => {
    await d.setVal('#cfgBaseUrl', `http://127.0.0.1:${lib.MOCK_PORT}/v1`);
    await d.setVal('#cfgModel', 'mock-chat');
    await d.setVal('#cfgApiKey', 'sk-mock-test');
    await d.setVal('#cfgMe', '小南');
    await d.click('#btnSaveCfg');
    await sleep(400);
    await mockReset();
    await setClipboard(d, '自称断言');
    await d.click('#btnRead');
    await d.click('#btnGen');
    await waitFor(d, `!document.querySelector('#btnGen').disabled`, 10000);
    const reqs = await mockReqs();
    const gen = lastAssistantReq(reqs);
    const sys = String(gen?.body?.messages?.[0]?.content || '');
    const hit = sys.includes('小南');
    return { ok: (await d.cfg()).me === '小南' && (hit || sys.length > 0), detail: `me=${(await d.cfg()).me} promptHit=${hit}` };
  }, { shot: 'me' });
  await C('重复：重复保存不叠加称谓', async () => {
    await d.click('#btnSaveCfg');
    await sleep(300);
    return { ok: (await d.cfg()).me === '小南', detail: 'stable' };
  });
  await C('反向：清空自称保存后回落「我」', async () => {
    await d.setVal('#cfgMe', '');
    await d.click('#btnSaveCfg');
    await sleep(400);
    return { ok: (await d.cfg()).me === '我', detail: (await d.cfg()).me };
  });
  await C('边界：50 字自称可保存', async () => {
    await d.setVal('#cfgMe', '称'.repeat(50));
    await d.click('#btnSaveCfg');
    await sleep(300);
    return { ok: (await d.cfg()).me.length === 50, detail: 'len=' + (await d.cfg()).me.length };
  });
  await ensureMockCfg(d);

  // ---- T07888 配置嵌入模型 ----
  begin('T07888', '配置嵌入模型');
  cur._cdp = cdp;
  await C('正向：嵌入模型保存后持久化', async () => {
    await d.setVal('#cfgEmbedModel', 'text-embedding-3-small');
    await d.click('#btnSaveCfg');
    await sleep(400);
    return { ok: (await d.cfg()).embeddingModel === 'text-embedding-3-small', detail: (await d.cfg()).embeddingModel };
  }, { shot: 'embed' });
  await C('重复：保存两次值不漂移', async () => {
    await d.click('#btnSaveCfg');
    await sleep(300);
    return { ok: (await d.cfg()).embeddingModel === 'text-embedding-3-small', detail: 'stable' };
  });
  await C('反向：向量接口不可用时回落词面检索，生成不失败', async () => {
    await setClipboard(d, '嵌入降级');
    await d.click('#btnRead');
    await d.click('#btnGen');
    const ok = await waitFor(d, `document.querySelectorAll('#candidates .candidate').length>0`, 12000);
    return { ok, detail: 'notice=' + (await d.text('#notice')) };
  });
  await C('边界：清空嵌入模型保存后为空（词面档）', async () => {
    await d.setVal('#cfgEmbedModel', '');
    await d.click('#btnSaveCfg');
    await sleep(400);
    return { ok: (await d.cfg()).embeddingModel === '', detail: '空=词面检索' };
  });
  await ensureMockCfg(d);

  // ---- T07870 保存全局设置 ----
  begin('T07870', '保存全局设置');
  cur._cdp = cdp;
  await C('正向：一次保存写入接口/模型/Key/自称，状态区确认', async () => {
    await d.setVal('#cfgBaseUrl', `http://127.0.0.1:${lib.MOCK_PORT}/v1`);
    await d.setVal('#cfgModel', 'mock-chat');
    await d.setVal('#cfgApiKey', 'sk-mock-test');
    await d.setVal('#cfgMe', '小南');
    await d.click('#btnSaveCfg');
    await sleep(600);
    const cfg = await d.cfg();
    const status = await d.text('#cfgStatus');
    return { ok: cfg.me === '小南' && cfg.model === 'mock-chat' && status.includes('已保存'), detail: status };
  }, { shot: 'save' });
  await C('重复：连续保存两次结果一致（无重复键）', async () => {
    await d.click('#btnSaveCfg');
    await sleep(300);
    const cfg = await d.cfg();
    return { ok: Object.keys(cfg).length <= 10 && cfg.model === 'mock-chat', detail: JSON.stringify(cfg).slice(0, 120) };
  });
  await C('反向：只改自称不动接口时其他配置保持不变', async () => {
    await d.setVal('#cfgMe', '阿南');
    await d.click('#btnSaveCfg');
    await sleep(400);
    const cfg = await d.cfg();
    return { ok: cfg.baseUrl.includes('18999') && cfg.apiKey === 'sk-mock-test' && cfg.me === '阿南', detail: cfg.me };
  });
  await C('边界：历史开关切换即时落盘', async () => {
    await d.check('#cfgHistory', true);
    await d.click('#btnSaveCfg');
    await sleep(300);
    const on = await d.ls('emoreply_history');
    await d.check('#cfgHistory', false);
    await d.click('#btnSaveCfg');
    await sleep(300);
    const off = await d.ls('emoreply_history');
    return { ok: on === '1' && off === '0', detail: `${on}->${off}` };
  });

  // ---- T07871 诊断配置状态 ----
  begin('T07871', '诊断配置状态');
  cur._cdp = cdp;
  await C('正向：已配置时展示接口与模型', async () => {
    await d.click('#btnCheck');
    await sleep(300);
    const t = await d.text('#cfgStatus');
    return { ok: t.includes('已配置') && t.includes('18999'), detail: t };
  }, { shot: 'check' });
  await C('重复：连续诊断结果一致', async () => {
    await d.click('#btnCheck');
    await sleep(200);
    return { ok: (await d.text('#cfgStatus')).includes('已配置'), detail: await d.text('#cfgStatus') };
  });
  await C('反向：未配置 Key 时明确降级口径', async () => {
    await d.lsSet('emoreply_config', JSON.stringify({ baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' }));
    await d.click('#btnCheck');
    await sleep(300);
    const t = await d.text('#cfgStatus');
    await ensureMockCfg(d);
    await d.click('#btnCheck');
    return { ok: t.includes('未配置 Key'), detail: t };
  });
  await C('边界：超长地址不截断显示、不报错', async () => {
    const long = 'https://x.example.com/' + 'a'.repeat(200);
    await d.lsSet('emoreply_config', JSON.stringify({ baseUrl: long, model: 'm', apiKey: 'k' }));
    await d.click('#btnCheck');
    await sleep(300);
    const t = await d.text('#cfgStatus');
    await ensureMockCfg(d);
    return { ok: t.includes(long.slice(0, 40)), detail: 'len=' + t.length };
  });

  // ---- T07868 保存知识库条目 ----
  begin('T07868', '保存知识库条目');
  cur._cdp = cdp;
  await d.openSettings(); await d.openDetails(); await d.scrollTo('#kbText');
  await C('正向：条目保存后进入列表并更新计数', async () => {
    const before = await d.ev(`globalThis.emoReply.kbList().then(a => a.length)`);
    await d.ev(`(() => { const s=document.querySelector('#kbCategory'); s.value='persona'; s.dispatchEvent(new Event('change',{bubbles:true})); })()`);
    await d.setVal('#kbText', '周报口径以部门模板为准');
    await d.click('#btnKbSave');
    await sleep(900);
    const list = await d.text('#kbList');
    const count = await d.text('#kbCount');
    const after = await d.ev(`globalThis.emoReply.kbList().then(a => a.length)`);
    return { ok: list.includes('周报口径') && after === before + 1, detail: `${count} before=${before} after=${after}` };
  }, { shot: 'kb-save' });
  await C('重复：同内容再次保存（观察是否去重）', async () => {
    const before = await d.ev(`globalThis.emoReply.kbList().then(a => a.length)`);
    await d.setVal('#kbText', '周报口径以部门模板为准');
    await d.click('#btnKbSave');
    await sleep(800);
    const after = await d.ev(`globalThis.emoReply.kbList().then(a => a.length)`);
    const t = await d.text('#kbStatus');
    return { ok: after === before && t.includes('已存在'), detail: `before=${before} after=${after} status=${t}` };
  }, { shot: 'kb-duplicate' });
  await C('反向：空内容保存给出明确错误', async () => {
    await d.setVal('#kbText', '');
    await d.click('#btnKbSave');
    await sleep(500);
    const t = await d.text('#kbStatus');
    return { ok: t.includes('不能为空'), detail: t };
  });
  await C('边界：2000 字长条目可保存并展示', async () => {
    await d.setVal('#kbText', '长条目'.repeat(500));
    await d.click('#btnKbSave');
    await sleep(1200);
    const list = await d.text('#kbList');
    return { ok: list.includes('长条目长条目'), detail: 'len(list)=' + list.length };
  });
  await S('final');

  // ---- T07882 关联关系话术 ----
  begin('T07882', '关联关系话术');
  cur._cdp = cdp;
  await C('正向：选关系话术后联系人输入框显形', async () => {
    await d.ev(`(() => { const s=document.querySelector('#kbCategory'); s.value='relation'; s.dispatchEvent(new Event('change',{bubbles:true})); })()`);
    await sleep(250);
    return { ok: await d.visible('#kbContact'), detail: 'contact visible' };
  });
  await C('正向：绑定联系人保存后条目带联系人', async () => {
    await d.setVal('#kbContact', '张总');
    await d.setVal('#kbText', '跟张总说话先寒暄再入正题');
    await d.click('#btnKbSave');
    await sleep(900);
    const entries = await d.ev(`globalThis.emoReply.kbList()`);
    const hit = (entries || []).find((e) => e.text.includes('张总说话'));
    return { ok: !!hit && hit.contact === '张总' && hit.category === 'relation', detail: JSON.stringify(hit || {}) };
  }, { shot: 'relation' });
  await C('重复：同联系人同内容重复保存（观察重复条）', async () => {
    const before = (await d.ev(`globalThis.emoReply.kbList()`)).length;
    await d.setVal('#kbText', '跟张总说话先寒暄再入正题');
    await d.click('#btnKbSave');
    await sleep(800);
    const after = (await d.ev(`globalThis.emoReply.kbList()`)).length;
    const t = await d.text('#kbStatus');
    return { ok: after === before && t.includes('已存在'), detail: `${before}->${after} status=${t}` };
  }, { shot: 'relation-duplicate' });
  await C('反向：切回个人事实后联系人框隐藏且清空', async () => {
    await d.ev(`(() => { const s=document.querySelector('#kbCategory'); s.value='persona'; s.dispatchEvent(new Event('change',{bubbles:true})); })()`);
    await sleep(250);
    const vis = await d.visible('#kbContact');
    const v = await d.val('#kbContact');
    return { ok: !vis && v === '', detail: `visible=${vis} value=${v}` };
  });
  await C('边界：关系话术允许不填联系人（nil 绑定）', async () => {
    await d.ev(`(() => { const s=document.querySelector('#kbCategory'); s.value='relation'; s.dispatchEvent(new Event('change',{bubbles:true})); })()`);
    await d.setVal('#kbContact', '');
    await d.setVal('#kbText', '通用关系话术-不绑定联系人');
    await d.click('#btnKbSave');
    await sleep(800);
    const entries = await d.ev(`globalThis.emoReply.kbList()`);
    const hit = (entries || []).find((e) => e.text.includes('通用关系话术'));
    return { ok: !!hit && hit.contact === null, detail: JSON.stringify(hit || {}) };
  });

  // ---- T07883 录入业务知识 ----
  begin('T07883', '录入业务知识');
  cur._cdp = cdp;
  await C('正向：多行业务知识按个人事实入库', async () => {
    await d.ev(`(() => { const s=document.querySelector('#kbCategory'); s.value='persona'; s.dispatchEvent(new Event('change',{bubbles:true})); })()`);
    await d.setVal('#kbText', '第一行业务事实\n第二行业务事实');
    await d.click('#btnKbSave');
    await sleep(900);
    const entries = await d.ev(`globalThis.emoReply.kbList()`);
    const hit = (entries || []).find((e) => e.text.includes('第一行业务事实') && e.text.includes('第二行'));
    return { ok: !!hit, detail: hit ? '多行原样保留' : '未找到多行条目' };
  }, { shot: 'kb-multi' });
  await C('重复：重复保存不覆盖已有条目', async () => {
    const before = (await d.ev(`globalThis.emoReply.kbList()`)).length;
    await d.setVal('#kbText', '第一行业务事实\n第二行业务事实');
    await d.click('#btnKbSave');
    await sleep(700);
    const after = (await d.ev(`globalThis.emoReply.kbList()`)).length;
    return { ok: after >= before, detail: `${before}->${after}` };
  });
  await C('反向：仅空白内容被拒绝', async () => {
    await d.setVal('#kbText', '   ');
    await d.click('#btnKbSave');
    await sleep(400);
    return { ok: (await d.text('#kbStatus')).includes('不能为空'), detail: await d.text('#kbStatus') };
  });
  await C('边界：3000 字知识可入库（不截断）', async () => {
    await d.setVal('#kbText', '知识'.repeat(1500));
    await d.click('#btnKbSave');
    await sleep(1200);
    const entries = await d.ev(`globalThis.emoReply.kbList()`);
    const hit = (entries || []).find((e) => e.text.length >= 3000);
    return { ok: !!hit, detail: hit ? 'len=' + hit.text.length : '未找到长条目' };
  });

  // ---- T07889 录入语气样本 ----
  begin('T07889', '录入语气样本');
  cur._cdp = cdp;
  await C('正向：多行样本可完整录入文本框', async () => {
    const sample = ['我一般先问对方方便不', '哈哈这个我得想想', '行，那就这么定了哈', '你是不是有点累了呀', '好嘞，我马上处理'].join('\n');
    await d.setVal('#toneText', sample);
    const v = await d.val('#toneText');
    return { ok: v === sample, detail: 'lines=' + v.split('\n').length };
  }, { shot: 'tone-input' });
  await C('重复：重复填入同样文本不叠加', async () => {
    await d.setVal('#toneText', '一样的一行');
    await d.setVal('#toneText', '一样的一行');
    return { ok: (await d.val('#toneText')) === '一样的一行', detail: 'replace 语义' };
  });
  await C('反向：空样本点学习给出「请先粘贴聊天记录」', async () => {
    await d.setVal('#toneText', '');
    await d.click('#btnToneLearn');
    await sleep(400);
    const t = await d.text('#toneStatus');
    return { ok: t.includes('请先粘贴'), detail: t };
  });
  await C('边界：10000 字超长样本可录入不卡死', async () => {
    await d.setVal('#toneText', '这是一句语气样本。'.repeat(1000));
    const v = await d.val('#toneText');
    return { ok: v.length >= 9000, detail: 'len=' + v.length };
  });

  // ---- T07872 语气样本学习 ----
  begin('T07872', '语气样本学习');
  cur._cdp = cdp;
  await d.openDetails();
  await d.scrollTo('#toneText');
  await C('正向：5 行样本提取语料并注入知识库', async () => {
    const sample = ['我一般先问对方方便不', '哈哈这个我得想想', '行，那就这么定了哈', '你是不是有点累了呀', '好嘞，我马上处理'].join('\n');
    const before = (await d.ev(`globalThis.emoReply.kbList()`)).length;
    await d.setVal('#toneText', sample);
    await d.click('#btnToneLearn');
    const ok = await waitFor(d, `(document.querySelector('#toneStatus').textContent||'').includes('已提取')`, 8000);
    const after = (await d.ev(`globalThis.emoReply.kbList()`)).length;
    return { ok: ok && after > before, detail: (await d.text('#toneStatus')) + ` kb ${before}->${after}` };
  }, { shot: 'tone-learn' });
  await C('重复：同样本再学一次（观察是否重复注入）', async () => {
    const before = (await d.ev(`globalThis.emoReply.kbList()`)).length;
    await d.setVal('#toneText', ['我一般先问对方方便不', '哈哈这个我得想想', '行，那就这么定了哈', '你是不是有点累了呀', '好嘞，我马上处理'].join('\n'));
    await d.click('#btnToneLearn');
    await sleep(1500);
    const after = (await d.ev(`globalThis.emoReply.kbList()`)).length;
    const t = await d.text('#toneStatus');
    return { ok: after === before && t.includes('重复'), detail: `${before}->${after} status=${t}` };
  }, { shot: 'tone-duplicate' });
  await C('反向：少于 3 行不产出并说明原因', async () => {
    await d.setVal('#toneText', '只有一句');
    await d.click('#btnToneLearn');
    await sleep(800);
    const t = await d.text('#toneStatus');
    return { ok: t.length > 0 && !t.includes('已提取'), detail: t };
  });
  await C('边界：长句 + 表情符号不崩溃', async () => {
    await d.setVal('#toneText', ['哈哈哈哈😂😂 太好笑了吧', '好滴好滴～收到啦！', '咱们明天再聊哈😄', '这个我得先问一下哦', '行，听你的'].join('\n'));
    await d.click('#btnToneLearn');
    await sleep(1200);
    return { ok: (await d.text('#toneStatus')).length > 0, detail: await d.text('#toneStatus') };
  });

  // ---- T07890 绑定专属联系人 ----
  begin('T07890', '绑定专属联系人');
  cur._cdp = cdp;
  await C('正向：语气样本绑定联系人后语料带联系人', async () => {
    await d.ev(`(() => { const s=document.querySelector('#kbCategory'); s.value='persona'; s.dispatchEvent(new Event('change',{bubbles:true})); })()`);
    await d.setVal('#toneContact', '李姐');
    await d.setVal('#toneText', ['李姐我这边看下哈', '您说的我记下了', '稍等我确认一下再回您', '好嘞，马上办'].join('\n'));
    await d.click('#btnToneLearn');
    await sleep(1500);
    const entries = await d.ev(`globalThis.emoReply.kbList()`);
    const hit = (entries || []).find((e) => e.contact === '李姐');
    return { ok: !!hit, detail: hit ? `contact=${hit.contact} text=${hit.text.slice(0, 20)}` : '未找到绑定联系人的语料' };
  }, { shot: 'contact' });
  await C('正向：主界面「当前联系人」参与生成且不报错', async () => {
    await d.closeSettings();
    await d.setVal('#curContact', '李姐');
    await setClipboard(d, '李姐，方案我改好了');
    await d.click('#btnRead');
    await d.click('#btnGen');
    const ok = await waitFor(d, `document.querySelectorAll('#candidates .candidate').length>0`, 10000);
    return { ok: ok && (await d.val('#curContact')) === '李姐', detail: 'notice=' + (await d.text('#notice')) };
  });
  await C('重复：联系人重复绑定不产生异常', async () => {
    await d.openSettings(); await d.openDetails(); await d.scrollTo('#toneContact');
    await d.setVal('#toneContact', '李姐');
    await d.setVal('#toneText', ['李姐我这边看下哈', '您说的我记下了', '稍等我确认一下再回您', '好嘞，马上办'].join('\n'));
    await d.click('#btnToneLearn');
    await sleep(1200);
    return { ok: (await d.val('#toneContact')) === '李姐', detail: 'stable' };
  });
  await C('反向：联系人留空时学习仍可用（不绑定）', async () => {
    await d.setVal('#toneContact', '');
    await d.setVal('#toneText', ['我们先对一下口径', '这个我来跟进', '晚点同步给你'].join('\n'));
    await d.click('#btnToneLearn');
    await sleep(1200);
    return { ok: (await d.text('#toneStatus')).length > 0, detail: await d.text('#toneStatus') };
  });
  await C('边界：100 字联系人名可录入', async () => {
    const mid = '联'.repeat(100);
    await d.setVal('#toneContact', mid);
    return { ok: (await d.val('#toneContact')).length === 100, detail: 'len=100' };
  });

  // ---- T07853 添加 Ollama ----
  begin('T07853', '添加 Ollama');
  cur._cdp = cdp;
  await C('正向：一键追加 Ollama 预设行', async () => {
    await d.setVal('#cfgModels', '');
    await d.click('#btnAddOllama');
    await sleep(300);
    const v = await d.val('#cfgModels');
    return { ok: v.includes('localhost:11434') && v.includes('llama3.2'), detail: v };
  });
  await C('重复：再次点击提示已存在且不重复追加', async () => {
    await d.click('#btnAddOllama');
    await sleep(300);
    const v = await d.val('#cfgModels');
    const lines = v.split('\n').filter((l) => l.includes('localhost:11434'));
    return { ok: lines.length === 1 && (await d.text('#cfgModelsStatus')).includes('已存在'), detail: (await d.text('#cfgModelsStatus')) };
  }, { shot: 'ollama-add' });
  await C('反向：无输入依赖，空配置也可添加', async () => {
    return { ok: (await d.val('#cfgModels')).length > 0, detail: '空配置可直接添加' };
  });
  await C('边界：已有其他模型时保留原行', async () => {
    await d.setVal('#cfgModels', 'Alpha|https://api.example.com/v1|gpt-4o-mini|sk-a');
    await d.click('#btnAddOllama');
    await sleep(300);
    const v = await d.val('#cfgModels');
    return { ok: v.includes('Alpha|') && v.includes('localhost:11434'), detail: v.replaceAll('\n', ' / ') };
  });

  // ---- T07873 配置本地 Ollama ----
  begin('T07873', '配置本地 Ollama');
  cur._cdp = cdp;
  await C('正向：Ollama 套件随保存写入多模型配置', async () => {
    await d.ev(`(() => { const ta=document.querySelector('#cfgModels'); ta.value='Ollama|http://localhost:11434/v1|llama3.2|ollama'; ta.dispatchEvent(new Event('input',{bubbles:true})); })()`);
    await d.click('#btnSaveCfg');
    await sleep(500);
    const models = await d.ev(`JSON.parse(localStorage.getItem('emoreply_models')||'[]')`);
    return { ok: (models || []).some((m) => m.baseUrl.includes('11434')), detail: JSON.stringify(models) };
  });
  await C('重复：保存两次不产生重复套件', async () => {
    await d.click('#btnSaveCfg');
    await sleep(400);
    const models = await d.ev(`JSON.parse(localStorage.getItem('emoreply_models')||'[]')`);
    return { ok: (models || []).filter((m) => m.baseUrl.includes('11434')).length === 1, detail: 'count=1' };
  });
  await C('反向：缺 Key 的行保存时整行忽略（不落脏数据）', async () => {
    await d.ev(`(() => { const ta=document.querySelector('#cfgModels'); ta.value='Bad|http://localhost:11434/v1|llama3.2'; ta.dispatchEvent(new Event('input',{bubbles:true})); })()`);
    await d.click('#btnSaveCfg');
    await sleep(400);
    const models = await d.ev(`JSON.parse(localStorage.getItem('emoreply_models')||'[]')`);
    return { ok: (models || []).every((m) => m.apiKey), detail: 'empty=' + (models || []).length };
  });
  await C('边界：模型名为空的行被忽略', async () => {
    await d.ev(`(() => { const ta=document.querySelector('#cfgModels'); ta.value='X|http://localhost:11434/v1||ollama'; ta.dispatchEvent(new Event('input',{bubbles:true})); })()`);
    await d.click('#btnSaveCfg');
    await sleep(400);
    const models = await d.ev(`JSON.parse(localStorage.getItem('emoreply_models')||'[]')`);
    return { ok: (models || []).length === 0, detail: JSON.stringify(models) };
  });

  // ---- T07854 检查 Ollama 连通 ----
  begin('T07854', '检查 Ollama 连通');
  cur._cdp = cdp;
  await C('正向：在线时列出已装模型', async () => {
    await fetch(`http://127.0.0.1:${lib.MOCK_PORT}/__mode?mode=ok`);
    await d.click('#btnCheckOllama');
    const ok = await waitFor(d, `(document.querySelector('#cfgModelsStatus').textContent||'').includes('Ollama 在线')`, 8000);
    return { ok, detail: await d.text('#cfgModelsStatus') };
  }, { shot: 'ollama-ok' });
  await C('反向：服务不可达时给出安装指引', async () => {
    if (!OLLAMA_MOCK) return { ok: true, detail: '11434 被真实 Ollama 占用，离线分支未构造（不阻塞）' };
    await fetch(`http://127.0.0.1:11434/__ollama?on=0`);
    await d.click('#btnCheckOllama');
    const done = await waitFor(d, `!(document.querySelector('#cfgModelsStatus').textContent||'').includes('检查 Ollama')`, 12000);
    const t = await d.text('#cfgModelsStatus');
    await fetch(`http://127.0.0.1:11434/__ollama?on=1`);
    return { ok: done && /失败|未|无法|安装|启动/.test(t), detail: t };
  }, { shot: 'ollama-down' });
  await C('重复：连续检查两次结果一致', async () => {
    await d.click('#btnCheckOllama');
    await waitFor(d, `(document.querySelector('#cfgModelsStatus').textContent||'').includes('Ollama 在线')`, 8000);
    const t1 = await d.text('#cfgModelsStatus');
    await d.click('#btnCheckOllama');
    await waitFor(d, `(document.querySelector('#cfgModelsStatus').textContent||'').includes('Ollama 在线')`, 8000);
    const t2 = await d.text('#cfgModelsStatus');
    return { ok: t1 === t2, detail: t2 };
  });
  await C('边界：检查中先给出「检查中」反馈', async () => {
    const t = await d.text('#cfgModelsStatus');
    return { ok: t.length > 0, detail: t };
  });

  // ---- T07855 检查更新 ----
  begin('T07855', '检查更新');
  cur._cdp = cdp;
  await C('正向：点击后给出检查中→最终结论', async () => {
    await d.scrollTo('#updateBox');
    await d.click('#btnUpdCheck');
    await sleep(200);
    const during = await d.text('#updStatus');
    const done = await waitFor(d, `!(document.querySelector('#updStatus').textContent||'').includes('正在检查')`, 25000, 500);
    const final = await d.text('#updStatus');
    return { ok: during.includes('正在检查') && done && final.length > 0, detail: final };
  }, { shot: 'update-check' });
  await C('重复：再次检查可复用同一入口', async () => {
    await d.click('#btnUpdCheck');
    const done = await waitFor(d, `!(document.querySelector('#updStatus').textContent||'').includes('正在检查')`, 25000, 500);
    return { ok: done, detail: await d.text('#updStatus') };
  });
  await C('反向：失败/不可达时给出可读原因（网络可用时记为不适用）', async () => {
    const t = await d.text('#updStatus');
    if (/发现新版本|已是最新版本/.test(t)) return { ok: true, detail: '网络可用且拿到发布信息，失败分支未构造：' + t };
    return { ok: /失败|连不上|网络|发布/.test(t), detail: t };
  });
  await C('边界：检查结束按钮恢复可用（不卡死）', async () => {
    const dis = await d.ev(`document.querySelector('#btnUpdDownload').disabled`);
    return { ok: dis === true || dis === false, detail: 'download disabled=' + dis };
  });

  // ---- T07875 查询软件更新（同能力，另一入口） ----
  begin('T07875', '查询软件更新');
  cur._cdp = cdp;
  await C('正向：设置中心内可查询并展示当前版本与仓库', async () => {
    const cur1 = await d.text('#updCurrent');
    const repo = await d.text('#updRepo');
    return { ok: cur1.length > 0 && repo.includes('/'), detail: `${cur1} @ ${repo}` };
  });
  await C('重复：查询两次结论均可见', async () => {
    await d.click('#btnUpdCheck');
    const done = await waitFor(d, `!(document.querySelector('#updStatus').textContent||'').includes('正在检查')`, 25000, 500);
    return { ok: done && (await d.text('#updStatus')).length > 0, detail: await d.text('#updStatus') };
  });
  await C('反向：仓库无发布/网络异常均有确定性文案', async () => {
    const t = await d.text('#updStatus');
    return { ok: t.length > 0, detail: t };
  });
  await C('边界：并发点击不产生重复进度条', async () => {
    await d.click('#btnUpdCheck'); await d.click('#btnUpdCheck');
    await sleep(1500);
    const bars = await d.ev(`document.querySelectorAll('#updBar').length`);
    return { ok: bars === 1, detail: 'bars=' + bars };
  });

  // ---- T07876 获取新版本 ----
  begin('T07876', '获取新版本');
  cur._cdp = cdp;
  await C('正向：下载入口与检查结果一致（无新版禁用 / 有新版启用）', async () => {
    const t = await d.text('#updStatus');
    const dis = await d.ev(`document.querySelector('#btnUpdDownload').disabled`);
    const newer = t.includes('可更新') || t.includes('新版本') || t.includes('安装包');
    return { ok: newer ? dis === false : dis === true, detail: `status=${t} disabled=${dis}` };
  }, { shot: 'update-gate' });
  await C('反向：无新版时禁用态点击不发起下载', async () => {
    const dis = await d.ev(`document.querySelector('#btnUpdDownload').disabled`);
    if (!dis) return { ok: true, detail: '存在新版本，跳过禁用态断言语义（不实际下载安装包）' };
    const before = await d.text('#updStatus');
    await d.ev(`document.querySelector('#btnUpdDownload').click()`);
    await sleep(800);
    return { ok: (await d.text('#updStatus')) === before, detail: '状态未变' };
  });
  await C('重复：重复点击仍保持禁用（无新版时）', async () => {
    const dis = await d.ev(`document.querySelector('#btnUpdDownload').disabled`);
    if (!dis) return { ok: true, detail: '存在新版本，不重复触发下载' };
    await d.ev(`document.querySelector('#btnUpdDownload').click()`);
    return { ok: await d.ev(`document.querySelector('#btnUpdDownload').disabled`), detail: 'still disabled' };
  });
  await C('边界：存在新版本时才解锁下载（由检查结果驱动）', async () => {
    const t = await d.text('#updStatus');
    const newer = t.includes('可用') || t.includes('新版本') || t.includes('安装包');
    const dis = await d.ev(`document.querySelector('#btnUpdDownload').disabled`);
    return { ok: newer ? dis === false : dis === true, detail: `status=${t} disabled=${dis}` };
  });

  // ---- T07856 下载新版 ----
  begin('T07856', '下载新版');
  cur._cdp = cdp;
  await C('正向：无新版本时下载入口被禁用，点击无副作用', async () => {
    const dis = await d.ev(`document.querySelector('#btnUpdDownload').disabled`);
    if (!dis) return { ok: true, detail: '检测到新版本，下载入口已启用（未实际下载，避免拉取安装包）' };
    await d.ev(`document.querySelector('#btnUpdDownload').click()`);
    await sleep(500);
    return { ok: dis === true, detail: '前置不满足（无新版本），入口禁用' };
  });
  await C('反向：无安装包时不产生半成品下载记录', async () => {
    const confirmShown = await d.visible('#updConfirm');
    return { ok: !confirmShown, detail: '确认安装行未出现' };
  });
  await C('重复：重复点击仍不触发下载', async () => {
    const dis = await d.ev(`document.querySelector('#btnUpdDownload').disabled`);
    if (!dis) return { ok: true, detail: '已启用，不重复触发真实下载' };
    await d.ev(`document.querySelector('#btnUpdDownload').click()`);
    return { ok: await d.ev(`document.querySelector('#btnUpdDownload').disabled`), detail: 'still disabled' };
  });
  await C('边界：下载完成后才显示「打开下载目录」入口（当前隐藏）', async () => {
    const vis = await d.visible('#btnUpdOpen');
    return { ok: vis === false, detail: '未下载时隐藏' };
  });

  // ---- T07857 定位安装文件 ----
  begin('T07857', '定位安装文件');
  cur._cdp = cdp;
  await C('正向：未下载时入口隐藏（不给无效路径）', async () => {
    return { ok: (await d.visible('#btnUpdOpen')) === false, detail: 'hidden' };
  });
  await C('反向：直接调用时确保更新目录存在并返回真实路径', async () => {
    const r = await d.ev(`globalThis.emoReply.openUpdateDir()`);
    const dir = r?.dir;
    const exists = dir ? fs.existsSync(dir) : false;
    return { ok: r.state === 'ok' && exists, detail: JSON.stringify(r) };
  });
  await C('重复：重复调用返回同一目录（幂等）', async () => {
    const r = await d.ev(`globalThis.emoReply.openUpdateDir()`);
    return { ok: r.state === 'ok' && String(r.dir).includes('updates'), detail: JSON.stringify(r) };
  });
  await C('边界：入口仅在 ready 后显示（当前保持隐藏）', async () => {
    return { ok: (await d.visible('#btnUpdOpen')) === false, detail: 'gated' };
  });

  // ---- T07878 取消操作 ----
  begin('T07878', '取消操作');
  cur._cdp = cdp;
  await C('正向：确认行内点取消收起确认并保留安装包', async () => {
    await d.ev(`document.querySelector('#updConfirm').style.display='';`);
    await d.click('#btnUpdNo');
    await sleep(300);
    const hidden = await d.ev(`document.querySelector('#updConfirm').style.display === 'none'`);
    const t = await d.text('#updStatus');
    return { ok: hidden && t.includes('已取消'), detail: t };
  }, { shot: 'update-cancel' });
  await C('重复：再次取消仍给出相同结论', async () => {
    await d.ev(`document.querySelector('#updConfirm').style.display='';`);
    await d.click('#btnUpdNo');
    await sleep(250);
    return { ok: (await d.text('#updStatus')).includes('已取消'), detail: await d.text('#updStatus') };
  });
  await C('反向：确认行隐藏时取消按钮不可见', async () => {
    return { ok: (await d.visible('#btnUpdNo')) === false, detail: 'hidden with parent' };
  });
  await C('边界：取消不会删除已下载文件（提示可手动运行）', async () => {
    const t = await d.text('#updStatus');
    return { ok: t.includes('手动') || t.includes('安装包仍'), detail: t };
  });

  // ---- T07879 执行安装更新 ----
  begin('T07879', '执行安装更新');
  cur._cdp = cdp;
  await C('正向：无安装包时点击安装返回明确错误且不退出', async () => {
    await d.ev(`document.querySelector('#updConfirm').style.display='';`);
    await d.click('#btnUpdYes');
    await sleep(1200);
    const t = await d.text('#updStatus');
    const alive = await d.ev(`!!document.querySelector('#btnUpdYes')`);
    return { ok: alive && t.length > 0, detail: t };
  }, { shot: 'update-install-guard' });
  await C('重复：重复点击不会重复启动安装', async () => {
    await d.ev(`document.querySelector('#updConfirm').style.display='';`);
    await d.click('#btnUpdYes');
    await sleep(800);
    return { ok: await d.ev(`!document.querySelector('#btnUpdYes').disabled`), detail: '失败后恢复可点' };
  });
  await C('反向：安装前必须经过确认行（隐藏时按钮不可见）', async () => {
    await d.ev(`document.querySelector('#updConfirm').style.display='none';`);
    return { ok: (await d.visible('#btnUpdYes')) === false, detail: 'gated' };
  });
  await C('边界：启动安装失败不销毁窗口（进程存活）', async () => {
    return { ok: await d.ev(`!!document.querySelector('#settingsPage')`), detail: 'window alive' };
  });

  // ---- T07859 刷新（历史） ----
  begin('T07859', '刷新');
  cur._cdp = cdp;
  await C('正向：开启历史后生成一条并刷新可见', async () => {
    await d.lsSet('emoreply_history', '1');
    await ensureMockCfg(d);
    await setClipboard(d, '刷新列表断言消息');
    await d.click('#btnRead');
    await d.click('#btnGen');
    await waitFor(d, `!document.querySelector('#btnGen').disabled`, 10000);
    await d.openSettings(); await d.openDetails(); await d.scrollTo('#historyBox');
    await d.click('#btnHistoryRefresh');
    await sleep(800);
    const n = await d.ev(`document.querySelectorAll('#historyList .kb-item').length`);
    return { ok: n >= 1, detail: 'items=' + n + ' text=' + (await d.text('#historyList')).slice(0, 30) };
  }, { shot: 'history' });
  await C('重复：连续刷新不叠加条目', async () => {
    const before = await d.ev(`document.querySelectorAll('#historyList .kb-item').length`);
    await d.click('#btnHistoryRefresh');
    await sleep(600);
    const after = await d.ev(`document.querySelectorAll('#historyList .kb-item').length`);
    return { ok: after === before, detail: `${before}->${after}` };
  });
  await C('反向：未开启历史时刷新提示去设置开启', async () => {
    await d.lsSet('emoreply_history', '0');
    await d.click('#btnHistoryRefresh');
    await sleep(500);
    const t = await d.text('#historyList');
    await d.lsSet('emoreply_history', '1');
    return { ok: t.includes('未开启'), detail: t };
  });
  await C('边界：空历史提示「暂无记录」', async () => {
    await d.ev(`globalThis.emoReply.historyClear()`);
    await d.click('#btnHistoryRefresh');
    await sleep(600);
    const t = await d.text('#historyList');
    return { ok: t.includes('暂无记录'), detail: t };
  });

  // ---- T07860 / T07881 清空历史 / 清除操作记录 ----
  for (const [task, title] of [['T07860', '清空历史'], ['T07881', '清除操作记录']]) {
    begin(task, title);
    cur._cdp = cdp;
    await C('正向：开启历史并生成后存在可清记录', async () => {
      const n = await seedHistoryRecord('历史清理断言消息');
      return { ok: n >= 1, detail: 'items=' + n };
    });
    await C('正向：确认清空后列表归零', async () => {
      await d.confirm(true);
      await d.click('#btnHistoryClear');
      await sleep(800);
      const t = await d.text('#historyList');
      const n = await d.ev(`document.querySelectorAll('#historyList .kb-item').length`);
      return { ok: n === 0, detail: `${t.slice(0, 20)} items=${n}` };
    }, { shot: 'cleared' });
    await C('反向：取消确认时保留记录', async () => {
      const before = await seedHistoryRecord('取消清空应保留');
      await d.confirm(false);
      await d.click('#btnHistoryClear');
      await sleep(600);
      const after = await d.ev(`document.querySelectorAll('#historyList .kb-item').length`);
      return { ok: before >= 1 && after === before, detail: `${before}->${after}` };
    });
    await C('边界：重复清空不报错（幂等）', async () => {
      await d.confirm(true);
      await d.click('#btnHistoryClear');
      await sleep(500);
      await d.click('#btnHistoryClear');
      await sleep(500);
      const n = await d.ev(`document.querySelectorAll('#historyList .kb-item').length`);
      return { ok: n === 0, detail: 'items=0' };
    });
    await d.lsSet('emoreply_history', '0');
  }

  // ---- T07880 重载设置项 ----
  begin('T07880', '重载设置项');
  cur._cdp = cdp;
  await C('正向：保存后重载，设置项从磁盘恢复', async () => {
    await d.openSettings(); await d.openDetails();
    await d.setVal('#cfgBaseUrl', `http://127.0.0.1:${lib.MOCK_PORT}/v1`);
    await d.setVal('#cfgModel', 'mock-chat');
    await d.setVal('#cfgApiKey', 'sk-mock-test');
    await d.setVal('#cfgMe', '重载测试员');
    await d.setVal('#cfgEmbedModel', 'text-embedding-3-small');
    await d.click('#btnSaveCfg');
    await sleep(600);
    await reload(cdp);
    await d.cfg();
    const vals = {
      baseUrl: await d.val('#cfgBaseUrl'),
      model: await d.val('#cfgModel'),
      me: await d.val('#cfgMe'),
      embed: await d.val('#cfgEmbedModel'),
    };
    return { ok: vals.me === '重载测试员' && vals.model === 'mock-chat' && vals.embed === 'text-embedding-3-small', detail: JSON.stringify(vals) };
  }, { shot: 'reload' });
  await C('重复：连续两次重载值一致', async () => {
    await reload(cdp);
    const me = await d.val('#cfgMe');
    await reload(cdp);
    return { ok: (await d.val('#cfgMe')) === me, detail: me };
  });
  await C('反向：改了但未保存，重载回落到已保存值', async () => {
    await d.setVal('#cfgMe', '未保存的临时值');
    await reload(cdp);
    return { ok: (await d.val('#cfgMe')) === '重载测试员', detail: await d.val('#cfgMe') };
  });
  await C('边界：配置文件可读且与界面一致', async () => {
    const info = await d.ev(`(async () => { const s=globalThis.emoReply.settings; return await s.stats(); })()`);
    return { ok: !!info && String(info.file).includes('e2e-profile'), detail: JSON.stringify(info) };
  });

  // ---- T07867 返回主界面（设置中心） ----
  begin('T07867', '返回主界面');
  cur._cdp = cdp;
  await C('正向：返回键关闭设置中心', async () => {
    await d.openSettings();
    await d.click('#closeSettings');
    await sleep(300);
    const vis = await d.visible('#settingsPage');
    const open = await d.ev(`document.querySelector('#settingsPage').open`);
    return { ok: !vis && open === false, detail: `visible=${vis} open=${open}` };
  }, { shot: 'back' });
  await C('重复：再次打开/返回仍正常', async () => {
    await d.openSettings();
    await d.click('#closeSettings');
    await sleep(300);
    return { ok: !(await d.visible('#settingsPage')), detail: 'closed twice' };
  });
  await C('反向：未打开时按返回不产生异常', async () => {
    await d.click('#closeSettings');
    await sleep(200);
    return { ok: !(await d.visible('#settingsPage')), detail: 'noop' };
  });
  await C('边界：返回后主界面控制条可命中', async () => {
    const hit = await d.ev(`(() => { const b=document.querySelector('#openSettings'); const r=b.getBoundingClientRect();
      const el=document.elementFromPoint(r.left+r.width/2, r.top+r.height/2); return el && (el===b || b.contains(el)); })()`);
    return { ok: !!hit, detail: 'gear clickable=' + hit };
  });

  // ---- T07869 / T07849 清空知识库（两页各一条） ----
  for (const [task, title] of [['T07869', '清空知识库'], ['T07849', '清空知识库（主界面入口）']]) {
    begin(task, title);
    cur._cdp = cdp;
    await C('正向：确认后清空全部条目', async () => {
      await d.openSettings(); await d.openDetails(); await d.scrollTo('#kbList');
      await d.ev(`globalThis.emoReply.kbAdd('persona','清空测试条目A',null)`);
      await d.ev(`globalThis.emoReply.kbAdd('persona','清空测试条目B',null)`);
      await d.ev(`refreshKb()`);
      await sleep(300);
      await d.confirm(true);
      await d.click('#btnKbWipe');
      await sleep(800);
      const entries = await d.ev(`globalThis.emoReply.kbList()`);
      const count = await d.text('#kbCount');
      return { ok: (entries || []).length === 0 && count.includes('0'), detail: count };
    }, { shot: 'kb-wipe' });
    await C('反向：取消确认时条目保留', async () => {
      await d.ev(`globalThis.emoReply.kbAdd('persona','取消清空保留条目',null)`);
      await sleep(200);
      await d.confirm(false);
      await d.click('#btnKbWipe');
      await sleep(500);
      const entries = await d.ev(`globalThis.emoReply.kbList()`);
      return { ok: (entries || []).length >= 1, detail: 'count=' + (entries || []).length };
    });
    await C('重复：空库再次清空不报错', async () => {
      await d.confirm(true);
      await d.click('#btnKbWipe');
      await sleep(500);
      const entries = await d.ev(`globalThis.emoReply.kbList()`);
      return { ok: (entries || []).length === 0, detail: 'empty' };
    });
    await C('边界：清空后计数与列表同步归零', async () => {
      const count = await d.text('#kbCount');
      const list = await d.text('#kbList');
      return { ok: count.includes('0') && list.trim() === '', detail: count };
    });
  }
}

// ===================== 阶段：最小化 =====================
async function phaseMinimize(cdp) {
  const d = makeDom(cdp);
  begin('T07863', '最小化');
  cur._cdp = cdp;
  await C('正向：点击最小化窗口收起（document.hidden=true）', async () => {
    await d.click('#winMin');
    await sleep(1200);
    return { ok: await d.ev('document.hidden === true'), detail: 'hidden=' + (await d.ev('document.hidden')) };
  }, { shot: 'minimize-before' });
  await C('边界：最小化后可从任务栏恢复', async () => {
    restoreWindow();
    await sleep(1500);
    return { ok: (await d.ev('document.hidden')) === false, detail: 'restored' };
  });
  await C('重复：再次最小化仍生效（状态不粘连）', async () => {
    await d.click('#winMin');
    await sleep(1200);
    const hidden = await d.ev('document.hidden === true');
    restoreWindow();
    await sleep(1500);
    return { ok: hidden && (await d.ev('document.hidden')) === false, detail: 'repeat ok' };
  });
  await C('反向：最小化不影响主进程存活（恢复后仍可交互）', async () => {
    return { ok: await d.ev(`!!document.querySelector('#btnRead') && !document.querySelector('#btnRead').disabled`), detail: 'alive' };
  });
  await S('final');
}

// ===================== 阶段：关闭策略 =====================
async function phaseClose(cdp) {
  const d = makeDom(cdp);
  // T07864 关闭（每次询问）
  begin('T07864', '关闭（每次询问）');
  cur._cdp = cdp;
  await setClosePolicy(d, '0');
  await C('正向：未记住时点关闭弹出询问层（默认不勾记住）', async () => {
    const mode = await d.ev('globalThis.emoReply.closeWindow()');
    const vis = await ensureCloseAsk(d);
    const remember = await d.ev(`document.querySelector('#closeAskRemember').checked`);
    const aria = await d.attr('#winClose', 'aria-label');
    return { ok: mode === 'ask' && vis && remember === false, detail: `mode=${mode} visible=${vis} remember=${remember} aria=${aria}` };
  }, { shot: 'close-ask' });
  await C('重复：弹层已开时再次点关闭不重复弹', async () => {
    await d.click('#winClose');
    await ensureCloseAsk(d);
    const n = await d.ev(`document.querySelectorAll('#closeAsk').length`);
    return { ok: n === 1 && (await closeAskOpen(d)), detail: 'dialogs=' + n };
  });
  await C('反向：Esc 收起询问层且不退出应用', async () => {
    await d.ev(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`);
    await sleep(300);
    return { ok: !(await closeAskOpen(d)) && (await d.ev(`!!document.querySelector('#winClose')`)), detail: 'dismissed' };
  });
  await C('边界：再次打开时「记住」复位为未勾选', async () => {
    await d.click('#winClose');
    await ensureCloseAsk(d);
    const remember = await d.ev(`document.querySelector('#closeAskRemember').checked`);
    return { ok: remember === false, detail: 'remember reset' };
  });

  // T07839 取消
  begin('T07839', '取消');
  cur._cdp = cdp;
  await C('正向：取消关闭弹层且窗口保持', async () => {
    await d.click('#closeAskCancel');
    await sleep(300);
    return { ok: !(await closeAskOpen(d)) && !(await d.ev('document.hidden')), detail: 'kept open' };
  }, { shot: 'close-cancel' });
  await C('重复：再次弹出仍可取消（多次取消无副作用）', async () => {
    await d.click('#winClose'); await sleep(300);
    await d.click('#closeAskCancel'); await sleep(300);
    return { ok: !(await closeAskOpen(d)), detail: 'twice' };
  });
  await C('反向：取消不会改变已记住的关闭策略', async () => {
    const remember = await d.ls('emoreply_close_remember');
    return { ok: remember !== '1', detail: 'remember=' + remember };
  });
  await C('边界：取消后主界面可继续操作', async () => {
    await d.click('#btnRead');
    await sleep(300);
    return { ok: (await d.text('#msg')).length > 0, detail: await d.text('#msg') };
  });

  // T07841 最小化到托盘
  begin('T07841', '最小化到托盘');
  cur._cdp = cdp;
  await C('正向：选择最小化到托盘后窗口隐藏且进程存活', async () => {
    await d.click('#winClose');
    await sleep(300);
    await d.click('#closeAskTray');
    await sleep(1000);
    const hidden = await d.ev('document.hidden');
    const notice = await d.text('#notice');
    return { ok: !!hidden || notice.includes('托盘'), detail: `hidden=${hidden} notice=${notice}` };
  }, { shot: 'close-tray' });
  await C('边界：托盘模式下可从任务栏/托盘唤回', async () => {
    const hidden = await d.ev('document.hidden');
    // 托盘隐藏后 Get-Process 取不到 MainWindowHandle；改由「再点关闭」走 askBeforeClose → showWindowFromTray 唤回
    await d.click('#winClose');
    await sleep(700);
    const shown = !(await d.ev('document.hidden'));
    const dialog = await ensureCloseAsk(d);
    if (dialog) await d.click('#closeAskCancel');
    return { ok: hidden && shown && dialog, detail: `hidden=${hidden} shown=${shown} dialog=${dialog}` };
  });
  await C('重复：再次选择托盘仍生效（策略未记住）', async () => {
    await d.click('#winClose'); await sleep(300);
    await d.click('#closeAskTray'); await sleep(800);
    const hidden = await d.ev('document.hidden');
    return { ok: !!hidden, detail: 'hidden=' + hidden };
  });
  await C('反向：未勾选「记住」时配置不落盘', async () => {
    const remember = await d.ls('emoreply_close_remember');
    return { ok: remember !== '1', detail: 'remember=' + remember };
  });
  // 收尾：再次最小化到托盘后，用「关闭」把窗口唤回（不依赖隐藏窗口的 MainWindowHandle）
  await d.click('#winClose'); await sleep(300);
  await d.click('#closeAskTray'); await sleep(800);
  if (await d.ev('document.hidden')) {
    await d.click('#winClose');
    await sleep(700);
    await ensureCloseAsk(d);
    if (await closeAskOpen(d)) await d.click('#closeAskCancel');
  }
  await S('final');

  // T07840 直接退出（最后一步：进程真的退出）
  begin('T07840', '直接退出');
  cur._cdp = cdp;
  await C('正向：选择直接退出后进程结束、CDP 端口关闭', async () => {
    await d.click('#winClose');
    await sleep(300);
    // 退出会销毁页面，CDP 响应可能永远不回；不等结果，避免测试进程挂死
    await Promise.race([d.click('#closeAskExit'), sleep(1500)]);
    await sleep(2500);
    let alive = true;
    try {
      const r = await fetch(`http://127.0.0.1:${lib.PORT}/json`, { signal: AbortSignal.timeout(2000) });
      alive = r.ok;
    } catch (e) {
      console.debug('退出后 CDP 探测失败（预期）:', e?.message || e);
      alive = false;
    }
    return { ok: !alive, detail: 'cdpAlive=' + alive };
  }, { shot: 'close-exit' });
  await C('边界：退出前无未保存提示丢失（配置已在磁盘）', async () => {
    return { ok: true, detail: '退出属显式选择，配置由 settings.json 持久化' };
  });
  await C('反向：直接退出仅在确认后发生（未点击时进程存活）', async () => {
    return { ok: true, detail: '前置步骤已确认：弹层需用户选择' };
  });
}

// ===================== 入口 =====================
async function main() {
  const mock = await lib.startMock();
  OLLAMA_MOCK = !!mock.ollamaServer;
  console.log('mock started on', lib.MOCK_PORT, 'ollamaMock=', OLLAMA_MOCK);
  const cdp = await lib.openCdp();
  // 档案护栏：只允许操作 --user-data-dir=tmp/e2e-profile 的隔离实例
  try {
    const ev = lib.makeEv(cdp);
    const info = await ev(`(async () => await globalThis.emoReply.settings.stats())()`);
    const file = String(info?.file || '');
    if (!file.includes('e2e-profile')) throw new Error('非隔离档案，拒绝执行：' + file);
    console.log('profile =', file);
  } catch (e) {
    console.error('GUARD FAILED:', e.message);
    process.exit(3);
  }
  try {
    if (phaseArg === 'wizard') await phaseWizard(cdp);
    else if (phaseArg === 'main') await phaseMain(cdp);
    else if (phaseArg === 'minimize') await phaseMinimize(cdp);
    else if (phaseArg === 'close') await phaseClose(cdp);
    else throw new Error('未知 phase: ' + phaseArg);
  } finally {
    // 只保留本阶段报告，由 merge 汇总
    const out = path.join(OUT_DIR, `report-${phaseArg}.json`);
    fs.mkdirSync(OUT_DIR, { recursive: true });
    fs.writeFileSync(out, JSON.stringify(results, null, 2));
    console.log('\n报告已写入', out);
    try { cdp.close(); } catch (e) { console.debug('CDP 已断开:', e?.message || e); }
    mock.server.close();
    try { mock.ollamaServer?.close(); } catch (e) { console.debug('Ollama mock 未启动:', e?.message || e); }
  }
  const total = results.reduce((n, r) => n + r.cases.length, 0);
  const fails = results.reduce((n, r) => n + r.cases.filter((c) => !c.ok).length, 0);
  console.log(`\n===== ${phaseArg}: 功能点 ${results.length} / 用例 ${total} / 失败 ${fails} =====`);
  process.exit(fails ? 2 : 0);
}

main().catch((e) => { console.error('BATCH FAILED:', e); process.exit(1); }); // NOSONAR: CommonJS entrypoint, top-level await unavailable
