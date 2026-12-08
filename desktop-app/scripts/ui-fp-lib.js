'use strict';
// T07837~T07890 桌面端功能点验收：CDP 驱动 + 本地 mock 依赖（LLM / Ollama）
// 与 ui-e2e.js 同源口径：只允许独立 profile，任何写操作都落 --user-data-dir 的临时档案。
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const PORT = 9222;
const MOCK_PORT = 18999;
const OUT_DIR = path.join(__dirname, '..', 'docs', 'evidence', 'T07837-T07890');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- mock：OpenAI 兼容流式接口 + Ollama /api/tags ----------
function startMock() {
  const state = { requests: [], mode: 'ok', ollama: true };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname === '/__reset') {
      state.requests = [];
      state.mode = 'ok';
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: true }));
    }
    if (url.pathname === '/__mode') {
      state.mode = url.searchParams.get('mode') || 'ok';
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ mode: state.mode }));
    }
    if (url.pathname === '/__requests') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(state.requests));
    }
    if (url.pathname === '/__ollama') {
      state.ollama = url.searchParams.get('on') !== '0';
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ollama: state.ollama }));
    }
    if (url.pathname === '/api/tags') {
      if (!state.ollama) {
        res.writeHead(503);
        return res.end('down');
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ models: [{ name: 'llama3.2:latest' }, { name: 'qwen2.5:7b' }] }));
    }
    if (url.pathname === '/v1/chat/completions' && req.method === 'POST') {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        let body = {};
        try { body = JSON.parse(raw); } catch (e) { console.debug('mock body 非 JSON:', e?.message || e); }
        state.requests.push({ at: Date.now(), body });
        if (state.mode === 'fail') {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: { message: 'mock upstream failure' } }));
        }
        if (state.mode === 'slow') {
          // 慢响应：用于验证忙碌态（按钮禁用）
          setTimeout(() => writeMockReply(res, body), 1200);
          return;
        }
        writeMockReply(res, body);
      });
      return;
    }
    res.writeHead(404);
    res.end('not found');
  });
  return new Promise((resolve) => {
    server.listen(MOCK_PORT, () => {
      // Ollama 探测走硬编码的 11434：同进程再起一个只回 /api/tags 的小服务；
      // 端口被真实 Ollama 占用时跳过 mock（此时测的是真实本机服务）。
      const ollama = http.createServer((req, res) => {
        const url = new URL(req.url, 'http://127.0.0.1');
        if (url.pathname === '/__ollama') {
          state.ollama = url.searchParams.get('on') !== '0';
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ ollama: state.ollama }));
        }
        if (url.pathname === '/api/tags') {
          if (!state.ollama) {
            res.writeHead(503);
            return res.end('down');
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ models: [{ name: 'llama3.2:latest' }, { name: 'qwen2.5:7b' }] }));
        }
        res.writeHead(404);
        res.end('not found');
      });
      ollama.on('error', (e) => {
        console.warn('Ollama mock 未启动（11434 被占用？）：', e.code);
        resolve({ server, state, port: MOCK_PORT });
      });
      ollama.listen(11434, () => resolve({ server, state, port: MOCK_PORT, ollamaServer: ollama }));
    });
  });
}

// 将 mock 回复按 SSE 分片写回；独立于请求回调，避免多层嵌套。
function writeMockReply(res, body) {
  const sys = String(body?.messages?.[0]?.content || '');
  const user = String(body?.messages?.[1]?.content || '');
  let text;
  if (sys.includes('判断对方这条消息是否需要用户回复')) text = 'NEED_REPLY';
  else if (sys.includes('文字润色助手')) text = '今天方便一起吃饭吗？我请客。';
  else if (user.includes('道歉')) text = '这次是我考虑不周，给你添麻烦了，我会马上改。';
  else text = '好呀，那我们晚点再约～';
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
  const parts = [text.slice(0, 4), text.slice(4, 10), text.slice(10)].filter(Boolean);
  let i = 0;
  const tick = () => {
    if (i < parts.length) {
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: parts[i++] } }] })}\n\n`);
      setTimeout(tick, 30);
    } else {
      res.write('data: [DONE]\n\n');
      res.end();
    }
  };
  tick();
}

// ---------- CDP ----------
async function getTarget() {
  const res = await fetch(`http://127.0.0.1:${PORT}/json`);
  const pages = await res.json();
  const page = pages.find((p) => p.type === 'page' && /index\.html/.test(p.url || ''));
  if (!page) throw new Error('未找到 EmoReply 页面：' + pages.map((p) => p.url).join(','));
  return page.webSocketDebuggerUrl;
}

function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let id = 0;
    const pending = new Map();
    function send(method, params = {}) {
      return new Promise((res2, rej2) => {
        const msgId = ++id;
        pending.set(msgId, { res2, rej2 });
        ws.send(JSON.stringify({ id: msgId, method, params }));
      });
    }
    ws.onopen = () => resolve({ send, close: () => ws.close() });
    ws.onerror = () => reject(new Error('WS error'));
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        const { res2, rej2 } = pending.get(msg.id);
        pending.delete(msg.id);
        msg.error ? rej2(new Error(JSON.stringify(msg.error))) : res2(msg.result);
      }
    };
  });
}

async function openCdp() {
  const cdp = await connect(await getTarget());
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await sleep(300);
  return cdp;
}

function makeEv(cdp) {
  return async (expr) => {
    const r = await cdp.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text || 'eval error');
    return r.result?.value;
  };
}

// 截图（窗口隐藏时明确跳过，不假装有证据）
async function shot(cdp, name) {
  const ev = makeEv(cdp);
  try {
    // 页面退出/关闭时 CDP 可能永不回包，这里必须自己设上限，否则整个测试进程挂死
    const hidden = await Promise.race([
      ev('document.hidden'),
      new Promise((_, rej) => setTimeout(() => rej(new Error('eval timeout')), 3000)),
    ]);
    if (hidden) return null;
  } catch (e) {
    console.debug('截图跳过（页面已退出/导航中）:', e?.message || e);
    return null; // 页面已退出/导航中：不产出假证据
  }
  const cap = cdp.send('Page.captureScreenshot', { format: 'png' });
  const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error('capture timeout')), 10000));
  try {
    const { data } = await Promise.race([cap, timeout]);
    fs.mkdirSync(OUT_DIR, { recursive: true });
    const file = path.join(OUT_DIR, name + '.png');
    fs.writeFileSync(file, Buffer.from(data, 'base64'));
    return file;
  } catch (e) {
    console.warn('  SKIP-SHOT', name, e.message);
    return null;
  }
}

async function reload(cdp) {
  const ev = makeEv(cdp);
  await ev('location.reload()');
  await sleep(1200);
  for (let i = 0; i < 20; i++) {
    try {
      const ready = await ev(`document.readyState === 'complete' && !!globalThis.emoReply`);
      if (ready) return;
    } catch (e) { console.debug('reload retry:', e?.message || e); }
    await sleep(300);
  }
}

// ---------- DOM 助手 ----------
const js = (v) => JSON.stringify(v);
const qel = (sel) => `document.querySelector(${js(sel)})`;

function makeDom(cdp) {
  const ev = makeEv(cdp);
  return {
    ev,
    async visible(sel) {
      return ev(`(() => { const e = ${qel(sel)}; if (!e) return false; const s = getComputedStyle(e);
        const r = e.getBoundingClientRect(); return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0; })()`);
    },
    async exists(sel) { return ev(`!!${qel(sel)}`); },
    async text(sel) { return (await ev(`(${qel(sel)} || {}).textContent || ''`)) || ''; },
    async val(sel) { return (await ev(`(${qel(sel)} || {}).value || ''`)) || ''; },
    async attr(sel, name) { return ev(`(${qel(sel)} || {}).getAttribute ? ${qel(sel)}.getAttribute(${js(name)}) : null`); },
    async click(sel) {
      return ev(`(() => { const e = ${qel(sel)}; if (!e) return 'NOEL'; e.click(); return 'OK'; })()`);
    },
    async setVal(sel, v) {
      return ev(`(() => { const e = ${qel(sel)}; if (!e) return 'NOEL'; e.value = ${js(v)};
        e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); return e.value; })()`);
    },
    async check(sel, on) {
      return ev(`(() => { const e = ${qel(sel)}; if (!e) return 'NOEL'; if (e.checked !== ${on}) e.click(); return e.checked; })()`);
    },
    async confirm(ok) { await ev(`window.confirm = () => ${ok}`); },
    async ls(key) { return ev(`localStorage.getItem(${js(key)})`); },
    async lsSet(key, v) { await ev(`localStorage.setItem(${js(key)}, ${js(v)})`); },
    async cfg() { return JSON.parse((await this.ls('emoreply_config')) || '{}'); },
    async openSettings() {
      if (!(await this.visible('#settingsPage'))) await this.click('#openSettings');
      await sleep(250);
      return this.visible('#settingsPage');
    },
    async closeSettings() {
      if (await this.visible('#settingsPage')) await this.click('#closeSettings');
      await sleep(200);
    },
    async openDetails() { await ev(`document.querySelectorAll('details').forEach(d => d.open = true)`); await sleep(150); },
    async scrollTo(sel) { await ev(`(() => { const e = ${qel(sel)}; if (e) e.scrollIntoView({block:'center'}); })()`); },
  };
}

const RESET_KEYS = ['emoreply_wizard_done', 'emoreply_config', 'emoreply_models', 'emoreply_commands',
  'emoreply_commands_seeded', 'emoreply_history', 'emoreply_ui_scale', 'emoreply_theme', 'emoreply_accent',
  'emoreply_close_action', 'emoreply_close_remember'];

async function resetProfile(d) {
  await d.ev(`(${JSON.stringify(RESET_KEYS)}).forEach((k) => localStorage.removeItem(k))`);
  await sleep(400);
}

module.exports = {
  PORT, MOCK_PORT, OUT_DIR, sleep, startMock, getTarget, connect, openCdp, makeEv, shot, reload,
  makeDom, resetProfile, RESET_KEYS, js,
};
