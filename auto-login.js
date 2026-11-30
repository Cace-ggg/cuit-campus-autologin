#!/usr/bin/env node
/*
 * 校园网(Ruijie SAM + CAS-SSO)一键自动登录
 * 原理:驱动本机 Chrome/Edge 打开门户登录页,自动填写账号密码、
 *      勾选协议、点击“立即登录”,再选择运营商(电信)并点击“确定”。
 */

const fs = require('fs');
const path = require('path');
const readline = require('readline');
const http = require('node:http');
const { execFile } = require('node:child_process');
const { createServer, isIPv4 } = require('node:net');
const { createHash } = require('node:crypto');
const { promisify } = require('node:util');
const puppeteer = require('puppeteer-core');

const ROOT = __dirname;
const CONFIG_FILE = path.join(ROOT, 'config.json');
const LOG_FILE = path.join(ROOT, 'login-log.txt');
const SHOT_FILE = path.join(ROOT, 'login-screenshot.png');
const HTML_FILE = path.join(ROOT, 'login-page.html');

const DEFAULT_CONFIG = {
  username: '',
  password: '',
  provider: '电信',
  portalUrl: 'http://10.254.241.66/portal/entry/pc/authenticate;flowParams=undefined;from=',
  headless: true,
  timeoutMs: 150000,
};

const CAMPUS_PORTAL = new URL(DEFAULT_CONFIG.portalUrl);
const CAMPUS_PROBE_URL = 'http://1.1.1.1/';
const TERMINAL_PROBE_URL = 'http://123.123.123.123/';
const RESUME_GAP_MS = 8000;
const execFileAsync = promisify(execFile);

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

// ---------------------------------------------------------------------------
// 小工具
// ---------------------------------------------------------------------------

function now() {
  return new Date().toLocaleTimeString('zh-CN', { hour12: false });
}

const logs = [];
function log(msg) {
  const line = `[${now()}] ${msg}`;
  logs.push(line);
  console.log(line);
}

// 每次运行都把全过程写到 login-log.txt,方便出问题时直接把日志发出去
function saveRunLog() {
  try {
    fs.writeFileSync(LOG_FILE, logs.join('\r\n'), 'utf8');
  } catch (_) {
    /* 写日志失败不影响登录流程 */
  }
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function acquireWindowsLoginLock() {
  const projectId = createHash('sha256').update(ROOT.toLowerCase()).digest('hex').slice(0, 16);
  const pipe = '\\\\.\\pipe\\campus-auto-login-' + projectId;
  return new Promise((resolve, reject) => {
    const lock = createServer((socket) => socket.destroy());
    lock.once('error', (error) => {
      if (error.code === 'EADDRINUSE') resolve(null);
      else reject(error);
    });
    lock.listen(pipe, () => {
      lock.unref();
      resolve(lock);
    });
  });
}

// 等待门户服务器可达(刚唤醒时 Wi-Fi/DHCP 可能还没就绪)
async function waitForPortal(url, seconds = 50) {
  const deadline = Date.now() + seconds * 1000;
  let attempt = 0;
  while (Date.now() < deadline) {
    attempt++;
    try {
      const res = await fetch(url, {
        redirect: 'manual',
        signal: AbortSignal.timeout(5000),
      });
      if (res.status < 500) {
        log(`门户已可达(第 ${attempt} 次尝试)`);
        return true;
      }
    } catch (_) {
      /* 网络还没就绪,继续等待 */
    }
    await sleep(2000);
  }
  return false;
}

async function campusProbeAddresses() {
  if (process.platform !== 'win32') return [undefined];

  // 从物理有线或 Wi-Fi 网卡发探测，才能让校园网网关看到原始 HTTP 请求。
  const script = [
    'Get-NetIPConfiguration',
    'Where-Object { $_.NetAdapter.HardwareInterface -and $_.IPv4DefaultGateway }',
    'ForEach-Object { $_.IPv4Address }',
    "Where-Object { $_.AddressState -eq 'Preferred' }",
    'Select-Object -ExpandProperty IPAddress -Unique',
  ].join(' | ');
  try {
    const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      windowsHide: true,
      timeout: 6000,
    });
    const addresses = stdout.trim().split(/\s+/).filter(isIPv4);
    if (addresses.length) return addresses;
  } catch (_) {
    // 无法读取网卡时，仍可尝试系统路由和原门户入口。
  }
  return [undefined];
}

function campusEntryUrl(location, probeUrl) {
  if (!location) return null;
  try {
    const target = new URL(location, probeUrl);
    const campusOrigin = target.origin === CAMPUS_PORTAL.origin || target.origin === `https://${CAMPUS_PORTAL.hostname}`;
    if (campusOrigin && !target.username && !target.password && /^\/(?:portal|eportal)\//.test(target.pathname)) {
      return target;
    }
  } catch (_) {
    // 网关响应可能包含无效链接。
  }
  return null;
}

function probeCampusGateway(probeUrl, localAddress) {
  return new Promise((resolve) => {
    const request = http.get(probeUrl, { agent: false, localAddress, signal: AbortSignal.timeout(4000) }, async (response) => {
      try {
        const { statusCode, headers } = response;
        if ([301, 302, 303, 307, 308].includes(statusCode)) {
          return resolve(campusEntryUrl(headers.location, probeUrl)?.href ?? null);
        }
        if (statusCode !== 200 || !/^text\/html(?:\s*;|$)/i.test(headers['content-type'] || '')) return resolve(null);

        // 校园网网关也会用 HTTP 200 的 HTML 传递带终端信息的登录链接。
        let html = '';
        response.setEncoding('utf8');
        for await (const chunk of response) {
          html += chunk;
          if (html.length > 16 * 1024) return resolve(null);
        }
        const links = html.matchAll(/(?:\blocation\.href|<a\b[^>]*?\bhref)\s*=\s*(["'])([^"'<>]+)\1/gi);
        for (const [, , link] of links) {
          const entry = campusEntryUrl(link.replace(/&amp;|&#38;|&#x26;/gi, '&'), probeUrl);
          if (entry?.pathname === '/eportal/index.jsp' && entry.searchParams.get('wlanuserip') && entry.searchParams.get('wlanacname')) {
            return resolve(entry.href);
          }
        }
        resolve(null);
      } catch (_) {
        resolve(null);
      } finally {
        response.destroy();
      }
    });
    request.on('error', () => resolve(null));
  });
}

async function findCampusGatewayEntry(probeUrls = [CAMPUS_PROBE_URL]) {
  const addresses = await campusProbeAddresses();
  const results = await Promise.all(addresses.flatMap((address) => probeUrls.map((url) => probeCampusGateway(url, address))));
  const entry = results.find(Boolean);
  if (entry) log('已从校园网网关获取认证入口。');
  return entry;
}

function normText(t) {
  return String(t || '').replace(/\s+/g, '').trim();
}

function hasAny(text, patterns) {
  const t = normText(text);
  return patterns.some((p) => (typeof p === 'string' ? t.includes(p) : p.test(t)));
}

function mergeConfig(existing) {
  const cfg = Object.assign({}, DEFAULT_CONFIG, existing || {});
  if (process.env.CAMPUS_USER) cfg.username = process.env.CAMPUS_USER;
  if (process.env.CAMPUS_PASS) cfg.password = process.env.CAMPUS_PASS;
  return cfg;
}

function loadConfig() {
  if (!fs.existsSync(CONFIG_FILE)) {
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(DEFAULT_CONFIG, null, 2), 'utf8');
    return Object.assign({}, DEFAULT_CONFIG);
  }
  try {
    return mergeConfig(JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')));
  } catch (e) {
    log(`配置文件解析失败:${e.message},使用默认值`);
    return Object.assign({}, DEFAULT_CONFIG);
  }
}

function saveConfig(cfg) {
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2), 'utf8');
}

const PROVIDERS = ['电信', '移动', '联通', '校园网'];

function parseProviderInput(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  if (/^[1-4]$/.test(s)) return PROVIDERS[Number(s) - 1];
  if (PROVIDERS.includes(s)) return s;
  return undefined;
}

async function withPrompter(fn) {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  const bufferedLines = [];
  const waiters = [];
  let closed = false;

  rl.on('line', (line) => {
    if (waiters.length) {
      waiters.shift()(line.trim());
    } else {
      bufferedLines.push(line.trim());
    }
  });
  rl.once('close', () => {
    closed = true;
    while (waiters.length) waiters.shift()('');
  });

  const ask = (question) => {
    process.stdout.write(question);
    if (bufferedLines.length) {
      const next = bufferedLines.shift();
      if (!process.stdin.isTTY) process.stdout.write('\n');
      return Promise.resolve(next);
    }
    if (closed) return Promise.resolve('');
    return new Promise((resolve) => waiters.push(resolve));
  };
  ask.isClosed = () => closed && bufferedLines.length === 0;

  try {
    return await fn(ask);
  } finally {
    rl.close();
  }
}

async function askProvider(ask, currentProvider, { allowKeep = false } = {}) {
  const fallback = PROVIDERS.includes(currentProvider) ? currentProvider : PROVIDERS[0];
  const hint = allowKeep ? `当前: ${fallback}, 直接回车保持不变` : '直接回车默认 1.电信';
  for (;;) {
    const raw = await ask(`请选择您的运营商: 1.电信 2.移动 3.联通 4.校园网 (${hint}): `);
    const parsed = parseProviderInput(raw);
    if (parsed === null) return fallback;
    if (parsed) return parsed;
    if (ask.isClosed()) return fallback;
    log('输入无效，请输入 1-4 或运营商名称(电信/移动/联通/校园网)。');
  }
}

async function ensureCredentials(cfg) {
  if (cfg.username && cfg.password && cfg.provider) return cfg;
  const interactive = !!(process.stdin && process.stdin.isTTY);
  if (!interactive) {
    throw new Error(
      'config.json 中还没有完整的登录信息。请先双击“一键登录.bat”或“修改登录信息.bat”填写账号、密码和运营商。'
    );
  }
  const missingCreds = !cfg.username || !cfg.password;
  log('检测到尚未配置完整登录信息，请按提示输入（仅保存在本机 config.json）：');
  await withPrompter(async (ask) => {
    while (!cfg.username && !ask.isClosed()) {
      cfg.username = await ask('请输入账号(学工号): ');
      if (!cfg.username && !ask.isClosed()) log('账号不能为空，请重新输入。');
    }
    while (!cfg.password && !ask.isClosed()) {
      cfg.password = await ask('请输入密码: ');
      if (!cfg.password && !ask.isClosed()) log('密码不能为空，请重新输入。');
    }
    if ((missingCreds || !cfg.provider) && !ask.isClosed()) {
      cfg.provider = await askProvider(ask, cfg.provider, { allowKeep: false });
    }
  });
  if (cfg.username && cfg.password) {
    if (!cfg.provider) cfg.provider = PROVIDERS[0];
    saveConfig(cfg);
    log(
      `已保存登录信息到 config.json（账号: ${cfg.username}，运营商: ${cfg.provider}）。若输入有误，可双击“修改登录信息.bat”重新修改。`
    );
  }
  return cfg;
}

// 只修改登录信息(账号、密码、运营商),不执行登录(--setup)
async function runSetup(cfg) {
  const old = {
    username: cfg.username || '',
    password: cfg.password || '',
    provider: PROVIDERS.includes(cfg.provider) ? cfg.provider : PROVIDERS[0],
  };
  if (old.username) {
    log(`当前已保存账号: ${old.username}，当前运营商: ${old.provider}`);
  }
  let enteredUser = false;
  let enteredPass = false;
  let changedProvider = false;

  await withPrompter(async (ask) => {
    const u = await ask(
      old.username ? '请输入新账号(学工号，直接回车保持不变): ' : '请输入账号(学工号): '
    );
    const p = await ask(old.password ? '请输入新密码(直接回车保持不变): ' : '请输入密码: ');
    const prov = await askProvider(ask, old.provider, { allowKeep: !!old.username });

    enteredUser = !!u;
    enteredPass = !!p;
    changedProvider = prov !== old.provider;
    cfg.username = u || old.username;
    cfg.password = p || old.password;
    cfg.provider = prov;
  });

  saveConfig(cfg);
  if (!enteredUser && !enteredPass && !changedProvider) {
    log(`没有修改内容，保持原样不变（账号: ${cfg.username || '未设置'}，运营商: ${cfg.provider}）。`);
  } else if (cfg.username && cfg.password) {
    log(
      `登录信息已保存到 config.json（账号: ${cfg.username}，运营商: ${cfg.provider}）。现在可以双击“一键登录.bat”测试一次。`
    );
  } else {
    log('账号或密码仍是空的，请再双击“修改登录信息.bat”补全，否则无法自动登录。');
  }
}

function findBrowser() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) return p;
    } catch (_) {
      /* ignore */
    }
  }
  return null;
}

async function launchBrowser(headless) {
  const exe = findBrowser();
  if (!exe) {
    throw new Error('未找到 Chrome/Edge。请安装 Chrome 后重试,或设置 CHROME_PATH 环境变量。');
  }
  log(`使用浏览器:${exe} (headless=${headless})`);
  const browser = await puppeteer.launch({
    executablePath: exe,
    headless: headless ? 'new' : false,
    protocolTimeout: 15000,
    defaultViewport: { width: 1200, height: 900 },
    args: [
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-blink-features=AutomationControlled',
      '--window-size=1200,900',
    ],
  });
  const page = await browser.newPage();
  await page.setUserAgent(UA);
  return { browser, page };
}

async function pageText(page) {
  const parts = [];
  for (const f of [page, ...page.frames()]) {
    try {
      const t = await f.evaluate(() => (document.body ? document.body.innerText : ''));
      if (t) parts.push(t);
    } catch (_) {
      /* 跨域或无 body 时跳过 */
    }
  }
  return parts.join('\n');
}

async function visibleHandle(frame, selector) {
  const handles = await frame.$$(selector);
  for (const h of handles) {
    const ok = await h
      .evaluate((el) => {
        if (!(el instanceof Element)) return false;
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
      })
      .catch(() => false);
    if (ok) return h;
  }
  return null;
}

async function findLoginContext(page) {
  const userSel = [
    'input#nameInput',
    'input[name="username"]',
    'input[placeholder*="账号"]',
    'input[placeholder*="学工号"]',
    'input[placeholder*="用户"]',
  ];
  const frames = [page, ...page.frames()];
  for (const f of frames) {
    for (const sel of userSel) {
      const user = await visibleHandle(f, sel);
      if (user) {
        const pass = await visibleHandle(f, 'input[type="password"]');
        if (pass) return { frame: f, user, pass };
      }
    }
  }
  return null;
}

async function findByText(page, patterns, tags = ['button', 'span', 'div', 'a', 'label', 'li']) {
  for (const f of page.frames()) {
    if (f.detached) continue;
    for (const tag of tags) {
      const handles = await f.$$(tag).catch(() => []);
      for (const h of handles) {
        const info = await h
          .evaluate((el, pats) => {
            if (!(el instanceof Element)) return null;
            const r = el.getBoundingClientRect();
            const s = getComputedStyle(el);
            if (r.width <= 0 || r.height <= 0 || s.visibility === 'hidden' || s.display === 'none') return null;
            const text = String(el.innerText || el.textContent || '').replace(/\s+/g, '').trim();
            if (!text) return null;
            const norm = text;
            for (const p of pats) {
              const hit = typeof p === 'string' ? norm.includes(p) : p.test(norm);
              if (hit) return { text };
            }
            return null;
          }, patterns)
          .catch(() => null);
        if (info) return { frame: f, handle: h, text: info.text };
      }
    }
  }
  return null;
}

async function clickIfExists(page, patterns, tags) {
  const found = await findByText(page, patterns, tags);
  if (found) {
    await found.handle.evaluate((el) => el.scrollIntoView({ block: 'center' })).catch(() => {});
    await found.handle.click().catch(async () => {
      await found.frame.evaluate((el) => el.click(), found.handle).catch(() => {});
    });
    log(`点击了包含“${found.text.slice(0, 40)}”的元素`);
    return true;
  }
  return false;
}

async function clickProviderService(page, provider) {
  const frames = [page, ...page.frames()];
  const candidates = [];
  for (const f of frames) {
    for (const tag of ['span', 'label', 'div', 'li', 'nz-option-item']) {
      const handles = await f.$$(tag).catch(() => []);
      for (const h of handles) {
        const info = await h
          .evaluate((el, p) => {
            if (!(el instanceof Element)) return null;
            const r = el.getBoundingClientRect();
            const s = getComputedStyle(el);
            if (r.width <= 0 || r.height <= 0 || s.visibility === 'hidden' || s.display === 'none') return null;
            const text = String(el.innerText || el.textContent || '').replace(/\s+/g, '').trim();
            if (!text || !text.includes(p) || text.length > 30) return null;
            return { text };
          }, provider)
          .catch(() => null);
        if (info) candidates.push({ frame: f, handle: h, text: info.text });
      }
    }
  }
  if (!candidates.length) return null;
  candidates.sort((a, b) => a.text.length - b.text.length);
  const pick = candidates[0];
  await pick.frame.evaluate((el) => {
    const row = el.closest('[class*="service-box"], [class*="service-item"], [class*="service_item"]') || el;
    row.click();
  }, pick.handle).catch(() => {});
  return pick.text;
}

// 在服务选择页上寻找“确定”按钮:优先找文字完全等于“确定/确认/OK”的
// 可用按钮,并等待它从不带 disabled 状态变成可点后再用真实点击触发。
async function clickServiceConfirm(page, timeoutMs = 9000) {
  const frames = [page, ...page.frames()];
  const exactTexts = ['确定', '确认', 'OK', 'Ok', 'ok', '好的'];
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const candidates = [];
    for (const f of frames) {
      for (const tag of ['button', 'a', 'span', 'div']) {
        const handles = await f.$$(tag).catch(() => []);
        for (const h of handles) {
          const info = await h
            .evaluate((el) => {
              if (!(el instanceof Element)) return null;
              const r = el.getBoundingClientRect();
              const s = getComputedStyle(el);
              if (r.width <= 0 || r.height <= 0 || s.visibility === 'hidden' || s.display === 'none') return null;
              const text = String(el.innerText || el.textContent || '').replace(/\s+/g, '').trim();
              if (!text || /重新登录|再次登录|不同意|取消/.test(text)) return null;
              const cls = String(el.className || '');
              const disabled =
                el.disabled === true ||
                el.getAttribute('disabled') !== null ||
                el.getAttribute('aria-disabled') === 'true' ||
                cls.includes('disabled');
              return {
                text,
                tag: el.tagName,
                disabled,
              };
            })
            .catch(() => null);
          if (!info) continue;
          const exact = exactTexts.includes(info.text);
          const include = exactTexts.some((t) => info.text.includes(t));
          if (!exact && !include) continue;
          candidates.push({ frame: f, handle: h, info, exact, include });
        }
      }
    }

    if (candidates.length) {
      candidates.sort((a, b) => {
        const score = (x) => {
          let n = 0;
          if (x.exact) n -= 100;
          if (x.info.tag === 'BUTTON' || x.info.tag === 'A') n -= 20;
          if (!x.info.disabled) n -= 10;
          n += x.info.text.length;
          return n;
        };
        return score(a) - score(b);
      });
      const best = candidates[0];
      if (!best.info.disabled) {
        await best.handle
          .evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
          .catch(() => {});
        try {
          await best.handle.click({ delay: 30 });
        } catch (_) {
          await best.frame
            .evaluate((el) => el.click(), best.handle)
            .catch(() => {});
        }
        return best.info.text;
      }
    }
    await sleep(300);
  }
  return null;
}

async function setValue(handle, value, label) {
  await handle.evaluate((el, v) => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
    setter.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
  log(`${label}已填写`);
}

async function handleAgreement(page) {
  // 门户/SSO 的“阅读并同意/同意并继续”弹窗、或“我已阅读并同意”勾选框
  let acted = false;
  const clickable = await findByText(
    page,
    [/同意并继续/, /我已阅读/, /同意并登录/, /同意/],
    ['button', 'a', 'span', 'div']
  );
  if (clickable) {
    const tag = await clickable.handle.evaluate((el) => el.tagName).catch(() => '');
    if (tag === 'BUTTON' || tag === 'A' || /btn/i.test(await clickable.handle.evaluate((el) => el.className || '').catch(() => ''))) {
      await clickable.handle.evaluate((el) => el.click()).catch(() => {});
      log(`点击了协议弹窗按钮:${clickable.text}`);
      acted = true;
    }
  }
  for (const f of page.frames()) {
    if (f.detached) continue;
    const box = await f.evaluate(() => {
      const cands = Array.from(document.querySelectorAll('input[type="checkbox"], .ant-checkbox, [class*="checkbox"]'));
      for (const el of cands) {
        let root = el.closest('label, nz-checkbox, .ant-checkbox-wrapper, .ant-modal, li, div');
        let text = '';
        let node = root || el.parentElement;
        for (let i = 0; node && i < 6; i++) {
          text = String(node.innerText || node.textContent || '').replace(/\s+/g, '');
          if (/协议|同意/.test(text)) break;
          node = node.parentElement;
        }
        if (/协议|同意/.test(text)) {
          const r = el.getBoundingClientRect();
          if (r.width > 0 && r.height > 0) return true;
        }
      }
      return false;
    }).catch(() => false);
    if (box) {
      await f.evaluate(() => {
        const el = Array.from(document.querySelectorAll('input[type="checkbox"], .ant-checkbox, [class*="checkbox"]')).find((x) => {
          const r = x.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        });
        if (el) {
          // ant-design 的自绘勾选框点击外壳;原生 checkbox 点击其 label
          const target =
            el.matches && el.matches('input[type="checkbox"]')
              ? el.closest('label, .ant-checkbox-wrapper, nz-checkbox') || el
              : el;
          if (target) target.click();
        }
      }).catch(() => {});
      log('勾选了协议复选框');
      acted = true;
    }
  }
  return acted;
}

async function dumpDiagnostics(page, reason) {
  log(`失败原因:${reason}`);
  try {
    const top = await page.evaluate(() => (document.documentElement ? document.documentElement.outerHTML.slice(0, 400000) : ''));
    fs.writeFileSync(HTML_FILE, top, 'utf8');
  } catch (_) {}
  try {
    await page.screenshot({ path: SHOT_FILE, fullPage: true });
    log(`已保存页面快照:${SHOT_FILE}`);
  } catch (_) {}
  fs.writeFileSync(LOG_FILE, logs.join('\n'), 'utf8');
  log(`已保存运行日志:${LOG_FILE}`);
}

async function isSuccess(page, text) {
  const u = page.url();
  const r1 = /\/finish|\/loginSuccess/.test(u);
  const r2 = /已成功连接网络|连接网络成功|认证成功|上网成功|login success/i.test(text);
  return r1 || r2;
}

// ---------------------------------------------------------------------------
// 主流程
// ---------------------------------------------------------------------------

async function openLoginPage(page, url, timeout = 60000) {
  const address = new URL(url);
  const label = address.origin + address.pathname.split(';')[0];
  log(`打开登录页:${label}`);
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout }).catch((e) => {
    log(`页面打开异常:${e.message.replace(url, label)}`);
  });
}

async function doLogin(cfg, inspectOnly, checkForResume = () => {}) {
  const probeGateway = cfg.portalUrl === DEFAULT_CONFIG.portalUrl;
  const entry = probeGateway ? await findCampusGatewayEntry() : undefined;
  checkForResume();
  const { browser, page } = await launchBrowser(cfg.headless);
  let terminalRedirectAt = 0;
  page.on('response', (response) => {
    if (terminalRedirectAt || response.status() !== 555) return;
    const url = new URL(response.url());
    if (url.hostname === CAMPUS_PORTAL.hostname && url.pathname === '/eportal/adaptor/queryTerminalInfo') {
      terminalRedirectAt = Date.now();
      log('校园网终端识别返回 HTTP 555，等待网关重定向。');
    }
  });
  page.on('pageerror', (e) => log(`页面脚本错误:${e.message}`));
  page.on('console', (m) => {
    const t = m.text();
    if (/error|fail|exception/i.test(t)) log(`[页面console] ${t.slice(0, 300)}`);
  });

  try {
    await openLoginPage(page, entry || cfg.portalUrl);
    checkForResume();

    if (inspectOnly) {
      await sleep(12000);
      const text = await pageText(page);
      log('==== 当前页面文本 ====');
      log(text.slice(0, 3000));
      const frames = [page, ...page.frames()];
      for (const f of frames) {
        try {
          const info = await f.evaluate(() => ({
            url: location.href,
            inputs: Array.from(document.querySelectorAll('input')).map((i) => ({
              type: i.type,
              id: i.id,
              name: i.name,
              placeholder: i.placeholder,
            })),
            buttons: Array.from(document.querySelectorAll('button')).map((b) => (b.innerText || '').trim()),
          }));
          log(`---- frame ${info.url} ----`);
          log(JSON.stringify(info, null, 2));
        } catch (_) {}
      }
      await page.screenshot({ path: SHOT_FILE, fullPage: true });
      log(`已保存截图:${SHOT_FILE}`);
      return;
    }

    await ensureCredentials(cfg);
    const deadline = Date.now() + cfg.timeoutMs;
    let retriedGateway = false;
    let loginSubmitted = false;

    while (Date.now() < deadline) {
      checkForResume();
      const text = await pageText(page);
      if (await isSuccess(page, text)) {
        log('检测到已登录成功页面,流程结束。');
        return;
      }

      await handleAgreement(page).catch((e) => {
        if (!/detached Frame|Execution context was destroyed/.test(e.message)) log(`协议处理异常:${e.message}`);
      });

      const ctx = await findLoginContext(page).catch(() => null);
      if (ctx) {
        checkForResume();
        await setValue(ctx.user, cfg.username, '账号');
        await setValue(ctx.pass, cfg.password, '密码');

        // 找到“立即登录”并等待其可点
        const btnCandidates = [
          ['button#submitBtn'],
          ['button[type="submit"]'],
        ];
        let btn = null;
        for (const sel of btnCandidates) {
          for (const s of sel) {
            btn = await visibleHandle(ctx.frame, s);
            if (btn) break;
          }
          if (btn) break;
        }
        if (!btn) {
          const found = await findByText(page, ['立即登录'], ['button']);
          if (found) btn = found.handle;
        }
        if (!btn) {
          log('未找到“立即登录”按钮,继续等待……');
          await sleep(2000);
          continue;
        }
        await btn.evaluate((el) => el.scrollIntoView({ block: 'center' })).catch(() => {});
        checkForResume();
        await btn.evaluate((el) => {
          if (el && typeof el.click === 'function') el.click();
        }).catch(() => {});
        log('已点击“立即登录”,等待认证结果……');
        loginSubmitted = true;
        break; // 进入认证等待阶段
      }

      if (probeGateway && !retriedGateway && terminalRedirectAt && Date.now() - terminalRedirectAt >= 8000) {
        retriedGateway = true;
        const retryEntry = await findCampusGatewayEntry([TERMINAL_PROBE_URL, CAMPUS_PROBE_URL]);
        checkForResume();
        const remaining = deadline - Date.now();
        if (retryEntry && remaining > 0) {
          await openLoginPage(page, retryEntry, Math.min(15000, remaining));
          continue;
        }
        log('HTTP 探测尚未收到校园网认证跳转。');
      }

      if (/账号|密码|学工号|立即登录/.test(text)) {
        log('登录表单已出现但尚未定位成功,继续尝试……');
      } else if (/网络连接中|terminal|连接中/.test(text)) {
        if (Math.floor((deadline - Date.now()) / 1000) % 15 === 0) {
          log('页面仍在“网络连接中/终端识别”阶段,请确认电脑已连接校园网……');
        }
      }
      await sleep(2000);
    }

    // ---------- 等待 SSO 返回、服务选择、最终成功 ----------
    checkForResume();
    let serviceClicked = false;
    let serviceSubmitted = false;
    let serviceSubmittedAt = 0;
    let serviceConfirmTries = 0;
    await handleAgreement(page).catch(() => {});
    while (Date.now() < deadline) {
      checkForResume();
      const text = await pageText(page);
      if (await isSuccess(page, text)) {
        log('登录成功:已进入完成/成功页面。');
        return;
      }
      if (serviceSubmitted && !serviceClicked && serviceSubmittedAt && Date.now() - serviceSubmittedAt >= 8000) {
        log('已选择运营商并点击“确定”,视为登录成功。');
        return;
      }
      await handleAgreement(page).catch(() => {});

      // 登录失败提示
      if (/账号或密码错误|用户名或密码|密码错误|登录失败|认证失败|密码不正确|不存在/.test(text)) {
        const msg = text.match(/账号或密码错误|用户名或密码错误|密码错误|登录失败|认证失败|密码不正确|不存在/)[0];
        throw new Error(`账号或密码可能有误:${msg}`);
      }
      if (/请输入验证码|验证码/.test(text)) {
        throw new Error('页面要求输入验证码/滑块,当前无法全自动处理,请打开脚本改 headless=false 手动完成一次。');
      }

      // 服务选择页:先选“电信”,再点确定
      if (!serviceSubmitted && !serviceClicked && (/\/serviceSelection/.test(page.url()) || /选择上网服务|请选择|电信|联通|移动|运营商/.test(text))) {
        const provider = (cfg.provider || '电信').trim();
        log(`服务选择页出现,准备选择“${provider}”……`);
        const svcText = await clickProviderService(page, provider);
        if (svcText) {
          await sleep(800);
          log(`已点击服务项:${svcText}`);
          serviceClicked = true;
        } else {
          log('未找到目标服务项,显示的服务如下:');
          log(text.slice(0, 800));
        }
      }

      if (serviceClicked) {
        const okText = await clickServiceConfirm(page, 9000);
        if (okText) {
          log(`已点击:${okText}`);
          serviceClicked = false; // 若又弹一次可再次点
          serviceSubmitted = true;
          serviceSubmittedAt = Date.now();
          serviceConfirmTries = 0;
        } else {
          serviceConfirmTries++;
          log(`未能自动点击“确定”(第 ${serviceConfirmTries} 次),将重新选择服务再试……`);
          serviceClicked = false;
          if (serviceConfirmTries >= 3) {
            throw new Error('服务选择页的“确定”按钮无法自动点击。请查看 login-page.html / login-screenshot.png。');
          }
        }
      }

      await sleep(1500);
    }

    checkForResume();
    const text = await pageText(page);
    if (await isSuccess(page, text)) {
      log('登录成功。');
      return;
    }
    if (serviceSubmitted) {
      log('已选择运营商并点击“确定”,视为登录成功(页面未跳转成功页也可)。');
      return;
    }
    const reason = terminalRedirectAt && !loginSubmitted
      ? '终端识别返回 HTTP 555 后未进入登录页。'
      : '登录超时,未确认成功。';
    await dumpDiagnostics(page, reason);
    throw new Error(reason);
  } finally {
    await browser.close().catch(() => {});
  }
}

async function runLogin(cfg) {
  await ensureCredentials(cfg);
  log('跳过入网检测,每次运行都强制执行登录……');
  for (;;) {
    let lastTick = Date.now();
    let resumed = false;
    const recordTick = () => {
      const now = Date.now();
      if (now - lastTick >= RESUME_GAP_MS) resumed = true;
      lastTick = now;
    };
    const checkForResume = () => {
      recordTick();
      if (resumed) throw new Error('系统暂停期间中断了登录流程。');
    };
    const timer = setInterval(recordTick, 1000).unref();

    try {
      const reachable = await waitForPortal(cfg.portalUrl);
      checkForResume();
      if (!reachable) throw new Error('门户服务器长时间不可达:请确认网线/Wi-Fi 已连接后重试。');
      log('门户可达,开始自动登录。');
      await doLogin(cfg, false, checkForResume);
      return;
    } catch (error) {
      recordTick();
      if (!resumed) throw error;
      log('检测到系统暂停后恢复，重新打开校园网认证页。');
    } finally {
      clearInterval(timer);
    }
  }
}

// ---------------------------------------------------------------------------
// 入口
// ---------------------------------------------------------------------------

(async () => {
  const args = process.argv.slice(2);
  const inspectOnly = args.includes('--inspect');
  const setupOnly = args.includes('--setup');
  const urlArg = args.find((a) => a.startsWith('--url='));
  let lock;
  log(`==== 校园网自动登录 ${new Date().toLocaleString('zh-CN')} ====`);
  try {
    if (!inspectOnly && !setupOnly && process.platform === 'win32') {
      lock = await acquireWindowsLoginLock();
      if (!lock) {
        log('已有校园网登录正在进行。');
        return;
      }
    }
    const cfg = loadConfig();
    if (urlArg) cfg.portalUrl = urlArg.slice('--url='.length);
    if (setupOnly) {
      await runSetup(cfg);
      process.exitCode = 0;
      return;
    }
    if (inspectOnly) await doLogin(cfg, true);
    else await runLogin(cfg);
    process.exitCode = 0;
  } catch (e) {
    log(`程序结束:${e.message}`);
    process.exitCode = 1;
  } finally {
    if (lock !== null) saveRunLog();
    lock?.close();
  }
})();
