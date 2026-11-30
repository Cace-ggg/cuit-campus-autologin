// ==UserScript==
// @name         校园网一键登录(成都信息工程大学)
// @namespace    https://github.com/Cace-ggg/cuit-campus-autologin
// @version      1.3.3
// @description  成都信息工程大学校园网登录页一键登录：支持跨域 SSO 登录框、可选打开页面自动登录、自动勾选协议、自动选择运营商并确认，账号密码仅保存在本地浏览器。
// @author       Cace-ggg
// @license      MIT
// @homepageURL  https://github.com/Cace-ggg/cuit-campus-autologin
// @supportURL   https://github.com/Cace-ggg/cuit-campus-autologin/issues
// @match        http://10.254.241.66/*
// @match        https://10.254.241.66/*
// @match        http://*.cuit.edu.cn/*
// @match        https://*.cuit.edu.cn/*
// @run-at       document-idle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_registerMenuCommand
// ==/UserScript==

(function () {
  'use strict';

  const CAMPUS_HOST = '10.254.241.66';
  const KEY_USER = 'campus_username';
  const KEY_PASS = 'campus_password';
  const KEY_PROVIDER = 'campus_provider';
  const KEY_AUTO_LOGIN = 'campus_auto_login';
  const SERVICE_DONE_KEY = 'campus_auto_service_done';
  const AUTO_LOGIN_AT_KEY = 'campus_auto_login_at';
  const AUTO_LOGIN_COOLDOWN_MS = 30000;
  const MSG_LOGIN = 'CAMPUS_ONEKEY_LOGIN_REQUEST';
  const MSG_DONE = 'CAMPUS_ONEKEY_LOGIN_DONE';
  const MSG_ABORT = 'CAMPUS_ONEKEY_LOGIN_ABORT';

  const getUsername = () => String(GM_getValue(KEY_USER, '') || '');
  const getPassword = () => String(GM_getValue(KEY_PASS, '') || '');
  const getProvider = () => String(GM_getValue(KEY_PROVIDER, '电信') || '电信').trim() || '电信';
  const getAutoLogin = () => GM_getValue(KEY_AUTO_LOGIN, false) === true;

  function saveConfig(username, password, provider, autoLogin) {
    GM_setValue(KEY_USER, username.trim());
    GM_setValue(KEY_PASS, password);
    GM_setValue(KEY_PROVIDER, (provider || '电信').trim() || '电信');
    GM_setValue(KEY_AUTO_LOGIN, !!autoLogin);
  }

  function clearConfig() {
    GM_deleteValue(KEY_USER);
    GM_deleteValue(KEY_PASS);
    GM_deleteValue(KEY_PROVIDER);
    GM_deleteValue(KEY_AUTO_LOGIN);
    sessionStorage.removeItem(AUTO_LOGIN_AT_KEY);
  }

  function isTopWindow() {
    try {
      return window.top === window.self;
    } catch (_) {
      return false;
    }
  }

  function isCampusHost(hostname = location.hostname) {
    return hostname === CAMPUS_HOST;
  }

  function isCuitHost(hostname = location.hostname) {
    return /(?:^|\.)cuit\.edu\.cn$/i.test(hostname);
  }

  function isCampusSsoTopPage() {
    if (!isCuitHost()) return false;
    const href = location.href || '';
    return href.includes(CAMPUS_HOST) || /\/cas-sso\//i.test(location.pathname || '');
  }

  function isAllowedOrigin(origin) {
    try {
      const url = new URL(origin);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
      return isCampusHost(url.hostname) || isCuitHost(url.hostname);
    } catch (_) {
      return false;
    }
  }

  function norm(text) {
    return String(text || '').replace(/\s+/g, '').trim();
  }

  function isVisible(el) {
    if (!(el instanceof Element)) return false;
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
  }

  function setInputValue(el, value) {
    const proto =
      el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    try {
      el.focus?.();
    } catch (_) {}
    if (setter) setter.call(el, value);
    else el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new Event('keyup', { bubbles: true }));
    el.dispatchEvent(new Event('blur', { bubbles: true }));
  }

  function visibleInDoc(doc, selector) {
    for (const el of doc.querySelectorAll(selector)) {
      if (isVisible(el)) return el;
    }
    return null;
  }

  function clickEl(el) {
    try {
      el.scrollIntoView?.({ block: 'center' });
    } catch (_) {}
    try {
      el.click();
      return true;
    } catch (_) {
      return false;
    }
  }

  function isDisabledEl(el) {
    const target = el.closest?.('button, a') || el;
    const cls = String(target.className || '');
    return (
      target.disabled === true ||
      target.getAttribute('disabled') !== null ||
      target.getAttribute('aria-disabled') === 'true' ||
      /\bdisabled\b|is-disabled|ant-btn-disabled/i.test(cls)
    );
  }

  function isUnobstructed(el) {
    const doc = el.ownerDocument;
    if (!doc || typeof doc.elementFromPoint !== 'function') return true;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    if (cx < 0 || cy < 0 || cx > window.innerWidth || cy > window.innerHeight) return true;

    const topEl = doc.elementFromPoint(cx, cy);
    if (!topEl) return true;
    if (el === topEl || el.contains(topEl) || topEl.contains(el)) return true;
    if (topEl.closest('#campus-onekey-bar')) return true;
    if (topEl.tagName === 'LABEL' && el.id && topEl.htmlFor === el.id) return true;
    if (el.tagName === 'INPUT' && el.parentElement?.contains(topEl)) {
      const topRect = topEl.getBoundingClientRect();
      if (topRect.height < window.innerHeight * 0.5) return true;
    }
    return false;
  }

  function isInteractiveStyle(el) {
    if (!isVisible(el)) return false;
    const style = getComputedStyle(el);
    if (style.pointerEvents === 'none' || parseFloat(style.opacity || '1') <= 0) return false;
    return isUnobstructed(el);
  }

  function isInputEditable(el) {
    if (!isInteractiveStyle(el)) return false;
    if (el.disabled === true || el.readOnly === true) return false;
    if (el.getAttribute('disabled') !== null || el.getAttribute('readonly') !== null) return false;
    if (el.getAttribute('aria-disabled') === 'true') return false;
    return !isDisabledEl(el);
  }

  function isClickable(el) {
    if (!isInteractiveStyle(el)) return false;
    return !isDisabledEl(el);
  }

  function hasLoginErrorOrCaptcha(doc) {
    const text = norm(doc.body?.innerText);
    return /账号或密码错误|用户名或密码|密码错误|登录失败|认证失败|密码不正确|用户不存在|请输入验证码|验证码/.test(
      text
    );
  }

  function editableInDoc(doc, selector) {
    for (const el of doc.querySelectorAll(selector)) {
      if (el.closest('#campus-onekey-bar, #campus-onekey-modal-host')) continue;
      if (isInputEditable(el)) return el;
    }
    return null;
  }

  function findLoginButton(doc, { allowDisabled = false } = {}) {
    const isMatch = (el) =>
      allowDisabled ? isVisible(el) && isUnobstructed(el) : isClickable(el);

    for (const el of doc.querySelectorAll('#submitBtn, button[type="submit"], input[type="submit"]')) {
      if (el.closest('#campus-onekey-bar, #campus-onekey-modal-host')) continue;
      if (isMatch(el)) return el;
    }

    const candidates = [];
    for (const el of doc.querySelectorAll('button, a, input[type="button"], [role="button"]')) {
      if (el.closest('#campus-onekey-bar, #campus-onekey-modal-host')) continue;
      if (!isMatch(el)) continue;
      const text = norm(el.tagName === 'INPUT' ? el.value : el.innerText || el.textContent);
      if (!text || text.length > 16 || /重新登录|再次登录|取消|不同意|扫码登录/.test(text)) continue;

      let priority = 0;
      if (text.includes('立即登录')) priority = 1;
      else if (text === '登录' || text === '确认登录') priority = 2;
      else if (text === '确定' || text === '确认') priority = 3;
      if (priority) candidates.push({ el, priority, tag: el.tagName, len: text.length });
    }

    if (!candidates.length) return null;
    candidates.sort((a, b) => a.priority - b.priority || a.len - b.len);
    return candidates[0].el;
  }

  function findReadyLoginElements(doc) {
    const user = editableInDoc(
      doc,
      '#nameInput, input[name="username"], input[placeholder*="账号"], input[placeholder*="学工号"], input[placeholder*="用户"]'
    );
    const pass = editableInDoc(doc, 'input[type="password"]');
    if (!user || !pass) return null;

    const loginBtn = findLoginButton(doc, { allowDisabled: true });
    if (!loginBtn) return null;

    return { user, pass, loginBtn };
  }

  function isCheckboxChecked(el) {
    if (el.matches('input[type="checkbox"]')) return !!el.checked;
    const inner = el.querySelector('input[type="checkbox"]');
    if (inner) return !!inner.checked;
    const cls = String(el.className || '');
    if (/\b(ant-checkbox-checked|ant-checkbox-wrapper-checked|is-checked|checked)\b/.test(cls)) {
      return true;
    }
    if (el.getAttribute('aria-checked') === 'true') return true;
    return !!el.closest('.ant-checkbox-checked, .ant-checkbox-wrapper-checked, .is-checked');
  }

  function handleAgreementInDoc(doc) {
    let acted = false;
    for (const btn of doc.querySelectorAll('button, a')) {
      if (!isVisible(btn) || isDisabledEl(btn)) continue;
      const text = norm(btn.innerText || btn.textContent);
      if (!text || /不同意|拒绝|取消/.test(text)) continue;
      if (/同意并继续|我已阅读|同意并|确认同意|^同意$/.test(text) && text.length <= 20) {
        clickEl(btn);
        acted = true;
        break;
      }
    }

    const visited = new Set();
    const boxes = doc.querySelectorAll('input[type="checkbox"], .ant-checkbox, [class*="checkbox"]');
    for (const el of boxes) {
      if (!isVisible(el)) continue;
      const group = el.closest('label, nz-checkbox, .ant-checkbox-wrapper') || el;
      if (visited.has(group)) continue;
      visited.add(group);

      let node = group;
      let around = '';
      for (let i = 0; node && i < 6; i++) {
        around = norm(node.innerText || node.textContent);
        if (/协议|同意/.test(around)) break;
        node = node.parentElement;
      }
      if (!/协议|同意/.test(around) || /不同意/.test(around)) continue;
      if (isCheckboxChecked(el) || isCheckboxChecked(group)) continue;

      const target = el.matches('input[type="checkbox"]') ? group : el;
      clickEl(target);
      acted = true;
    }
    return acted;
  }

  let agreementTimer = null;
  function startAgreementWatcher(timeoutMs) {
    if (agreementTimer) clearInterval(agreementTimer);
    const started = Date.now();
    let attempts = 0;
    agreementTimer = setInterval(() => {
      attempts++;
      if (Date.now() - started > timeoutMs || attempts > 30) {
        clearInterval(agreementTimer);
        agreementTimer = null;
        return;
      }
      handleAgreementInDoc(document);
    }, 500);
  }

  let localSubmitInProgress = false;
  let stopLocalSubmitWait = null;

  function cancelLocalSubmitWait() {
    stopLocalSubmitWait?.();
    stopLocalSubmitWait = null;
    localSubmitInProgress = false;
  }

  function tryFillLocal(cfg, { auto = false, onSubmitted, onFailed } = {}) {
    if (auto && hasLoginErrorOrCaptcha(document)) return 'abort';
    if (localSubmitInProgress) return 'pending';

    const ready = findReadyLoginElements(document);
    if (!ready) return false;

    handleAgreementInDoc(document);
    setInputValue(ready.user, cfg.username);
    setInputValue(ready.pass, cfg.password);

    const submitIfClickable = () => {
      const clickableBtn = findLoginButton(document, { allowDisabled: false });
      if (!clickableBtn) return false;
      clickEl(clickableBtn);
      startAgreementWatcher(20000);
      return true;
    };

    if (submitIfClickable()) {
      onSubmitted?.();
      return true;
    }

    localSubmitInProgress = true;
    let tries = 0;
    const waitTimer = setInterval(() => {
      tries++;
      if (auto && hasLoginErrorOrCaptcha(document)) {
        cancelLocalSubmitWait();
        onFailed?.('abort');
        return;
      }
      handleAgreementInDoc(document);
      if (submitIfClickable()) {
        cancelLocalSubmitWait();
        onSubmitted?.();
        return;
      }
      if (tries >= 34) {
        cancelLocalSubmitWait();
        onFailed?.('timeout');
      }
    }, 150);

    stopLocalSubmitWait = () => clearInterval(waitTimer);
    return 'pending';
  }

  const seenMessages = new Set();
  let lastIframeSubmitAt = 0;
  function listenForLoginRequest() {
    window.addEventListener('message', (e) => {
      const data = e.data;
      if (!data || typeof data !== 'object') return;
      if (!isAllowedOrigin(e.origin)) return;

      if (data.type === MSG_LOGIN && typeof data.id === 'string') {
        if (isTopWindow()) return;
        if (seenMessages.has(data.id)) return;
        seenMessages.add(data.id);

        const signal = { type: MSG_LOGIN, id: data.id, auto: !!data.auto };
        document.querySelectorAll('iframe').forEach((frame) => {
          try {
            frame.contentWindow?.postMessage(signal, '*');
          } catch (_) {}
        });

        if (data.auto && Date.now() - lastIframeSubmitAt < 15000) return;

        const username = getUsername().trim();
        const password = getPassword();
        if (!username || !password) return;

        const result = tryFillLocal(
          { username, password },
          {
            auto: !!data.auto,
            onSubmitted: () => {
              lastIframeSubmitAt = Date.now();
              try {
                e.source?.postMessage({ type: MSG_DONE, id: data.id, ok: true }, e.origin);
              } catch (_) {}
            },
            onFailed: (reason) => {
              if (reason !== 'abort') return;
              try {
                e.source?.postMessage({ type: MSG_ABORT, id: data.id }, e.origin);
              } catch (_) {}
            },
          }
        );
        if (result === 'abort') {
          try {
            e.source?.postMessage({ type: MSG_ABORT, id: data.id }, e.origin);
          } catch (_) {}
        }
        return;
      }

      if ((data.type === MSG_DONE || data.type === MSG_ABORT) && typeof data.id === 'string') {
        try {
          if (window.parent && window.parent !== window && e.source && e.source !== window.parent) {
            window.parent.postMessage({ type: data.type, id: data.id, ok: data.ok }, '*');
          }
        } catch (_) {}
      }
    });
  }

  function openSettingsModal(onSaved) {
    const existing = document.getElementById('campus-onekey-modal-host');
    if (existing) existing.remove();

    const host = document.createElement('div');
    host.id = 'campus-onekey-modal-host';
    const shadow = host.attachShadow({ mode: 'closed' });
    shadow.innerHTML = `
      <style>
        .mask {
          position: fixed; inset: 0; z-index: 2147483647;
          background: rgba(15, 23, 42, 0.45);
          display: flex; align-items: center; justify-content: center;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif;
        }
        .card {
          width: 340px; max-width: calc(100vw - 32px);
          background: #fff; color: #0f172a; border-radius: 14px;
          padding: 20px; box-shadow: 0 20px 50px rgba(0, 0, 0, 0.25);
          box-sizing: border-box;
        }
        .title { font-size: 16px; font-weight: 600; margin: 0 0 16px; }
        .field { margin-bottom: 12px; }
        .field label { display: block; font-size: 13px; font-weight: 500; margin-bottom: 6px; color: #334155; }
        .field input,
        .field select {
          width: 100%; height: 38px; padding: 0 12px; box-sizing: border-box;
          border: 1px solid #cbd5e1; border-radius: 8px; font-size: 14px;
          background: #fff; color: #0f172a; outline: none;
        }
        .field input:focus,
        .field select:focus { border-color: #00becf; box-shadow: 0 0 0 3px rgba(0, 190, 207, 0.16); }
        .switch-row {
          display: flex; align-items: center; justify-content: space-between;
          margin: 14px 0 4px; font-size: 14px; font-weight: 500; color: #1e293b; cursor: pointer;
        }
        .switch { position: relative; width: 42px; height: 24px; flex-shrink: 0; }
        .switch input { opacity: 0; width: 0; height: 0; position: absolute; }
        .slider {
          position: absolute; inset: 0; border-radius: 999px;
          background: #cbd5e1; transition: background 0.18s ease;
        }
        .slider::before {
          content: ''; position: absolute; left: 3px; top: 3px;
          width: 18px; height: 18px; border-radius: 50%; background: #fff;
          box-shadow: 0 1px 3px rgba(0, 0, 0, 0.2); transition: transform 0.18s ease;
        }
        .switch input:checked + .slider { background: #00becf; }
        .switch input:checked + .slider::before { transform: translateX(18px); }
        .actions { display: flex; justify-content: flex-end; gap: 10px; margin-top: 18px; }
        .btn {
          height: 36px; padding: 0 16px; border-radius: 8px; font-size: 14px;
          font-weight: 500; cursor: pointer; border: none;
        }
        .btn-cancel { background: #f1f5f9; color: #334155; }
        .btn-save { background: linear-gradient(135deg, #00cfa9, #00becf 49%, #4798cb); color: #fff; }
      </style>
      <div class="mask">
        <form class="card">
          <div class="title">校园网登录设置</div>
          <div class="field">
            <label for="u">账号</label>
            <input id="u" type="text" autocomplete="username" required />
          </div>
          <div class="field">
            <label for="p">密码</label>
            <input id="p" type="password" autocomplete="current-password" required />
          </div>
          <div class="field">
            <label for="s">运营商</label>
            <select id="s">
              <option value="电信">电信</option>
              <option value="联通">联通</option>
              <option value="移动">移动</option>
              <option value="校园网">校园网</option>
            </select>
          </div>
          <label class="switch-row" for="a">
            <span>打开页面自动登录</span>
            <span class="switch">
              <input id="a" type="checkbox" />
              <span class="slider"></span>
            </span>
          </label>
          <div class="actions">
            <button type="button" class="btn btn-cancel">取消</button>
            <button type="submit" class="btn btn-save">保存</button>
          </div>
        </form>
      </div>
    `;

    const mask = shadow.querySelector('.mask');
    const form = shadow.querySelector('form');
    const uInput = shadow.getElementById('u');
    const pInput = shadow.getElementById('p');
    const sSelect = shadow.getElementById('s');
    const aInput = shadow.getElementById('a');
    const cancelBtn = shadow.querySelector('.btn-cancel');

    const presets = ['电信', '联通', '移动', '校园网'];
    const currentProvider = getProvider();

    uInput.value = getUsername();
    pInput.value = getPassword();
    sSelect.value = presets.includes(currentProvider) ? currentProvider : '电信';
    aInput.checked = getAutoLogin();

    const close = () => {
      document.removeEventListener('keydown', onKeydown);
      host.remove();
    };
    const onKeydown = (ev) => {
      if (ev.key === 'Escape') close();
    };

    document.addEventListener('keydown', onKeydown);
    cancelBtn.addEventListener('click', close);
    mask.addEventListener('click', (ev) => {
      if (ev.target === mask) close();
    });
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const username = uInput.value.trim();
      const password = pInput.value;
      const provider = presets.includes(sSelect.value) ? sSelect.value : '电信';
      if (!username || !password) return;
      saveConfig(username, password, provider, aInput.checked);
      close();
      if (typeof onSaved === 'function') onSaved();
    });

    (document.body || document.documentElement).appendChild(host);
    (uInput.value ? pInput : uInput).focus();
  }

  function isSuccessPage() {
    const url = location.href || '';
    if (/\/finish|\/loginSuccess/i.test(url)) return true;
    const bodyText = norm(document.body?.innerText);
    return /已成功连接网络|连接网络成功|认证成功|上网成功|loginsuccess/i.test(bodyText);
  }

  function isLoginCandidatePage() {
    if (isSuccessPage()) return false;
    const p = location.pathname || '';
    if (p.includes('/cas-sso/') || p.includes('/pc/center') || p.includes('/portal/entry/pc/authenticate')) {
      return true;
    }
    return !!(
      visibleInDoc(document, '#nameInput, input[name="username"], input[placeholder*="账号"]') ||
      visibleInDoc(document, 'input[type="password"]')
    );
  }

  function isServiceSelectionPage() {
    if (!isCampusHost()) return false;
    const path = location.pathname || '';
    const bodyText = norm(document.body?.innerText);
    const provider = getProvider();
    return (
      path.includes('/serviceSelection') ||
      bodyText.includes('选择上网服务') ||
      ((bodyText.includes(provider) || bodyText.includes('电信')) &&
        (bodyText.includes('确定') || bodyText.includes('确认')))
    );
  }

  let stopActiveLoginFlow = null;
  function startLoginFlow(btn, { auto = false } = {}) {
    const username = getUsername().trim();
    const password = getPassword();
    if (!username || !password) {
      if (!auto) openSettingsModal(() => startLoginFlow(btn, { auto: false }));
      return;
    }

    stopActiveLoginFlow?.();
    sessionStorage.removeItem(SERVICE_DONE_KEY);

    if (btn) {
      btn.disabled = !auto;
      btn.textContent = auto ? '等待页面就绪…' : '正在检测登录表单…';
    }

    const pendingIds = new Set();
    let ticks = 0;
    const maxTicks = auto ? 60 : 50;

    const cleanup = () => {
      clearInterval(timer);
      cancelLocalSubmitWait();
      window.removeEventListener('message', onMessage);
      if (stopActiveLoginFlow === cleanup) stopActiveLoginFlow = null;
    };
    stopActiveLoginFlow = cleanup;

    const markSubmitted = () => {
      if (auto) sessionStorage.setItem(AUTO_LOGIN_AT_KEY, String(Date.now()));
      startAgreementWatcher(20000);
      cleanup();
      if (btn) {
        btn.disabled = false;
        btn.textContent = auto ? '已自动提交，等待认证…' : '已提交，等待认证…';
      }
    };

    const onMessage = (e) => {
      if (!isAllowedOrigin(e.origin)) return;
      const d = e.data;
      if (!d || typeof d.id !== 'string' || !pendingIds.has(d.id)) return;
      if (d.type === MSG_DONE) {
        markSubmitted();
      } else if (d.type === MSG_ABORT && auto) {
        cleanup();
        if (btn) {
          btn.disabled = false;
          btn.textContent = '一键登录';
        }
      }
    };
    window.addEventListener('message', onMessage);

    const attempt = () => {
      if (document.getElementById('campus-onekey-modal-host')) return;
      if (auto && !getAutoLogin()) {
        cleanup();
        if (btn) {
          btn.disabled = false;
          btn.textContent = '一键登录';
        }
        return;
      }
      if (isSuccessPage()) {
        sessionStorage.removeItem(AUTO_LOGIN_AT_KEY);
        cleanup();
        document.getElementById('campus-onekey-bar')?.remove();
        return;
      }
      if (isServiceSelectionPage()) {
        cleanup();
        if (btn) {
          btn.disabled = false;
          btn.textContent = '已登录，正在选运营商…';
        }
        return;
      }

      const localResult = tryFillLocal(
        { username, password },
        {
          auto,
          onSubmitted: markSubmitted,
          onFailed: (reason) => {
            cleanup();
            if (btn) {
              btn.disabled = false;
              btn.textContent =
                reason === 'abort' || auto ? '一键登录' : '登录按钮不可点击，请重试';
            }
          },
        }
      );
      if (localResult === 'abort') {
        cleanup();
        if (btn) {
          btn.disabled = false;
          btn.textContent = '一键登录';
        }
        return;
      }
      if (localResult === true) return;
      if (localResult === 'pending') {
        if (btn) btn.textContent = '已填表，等待登录键就绪…';
        return;
      }

      const msgId = Date.now() + '_' + Math.random().toString(16).slice(2);
      pendingIds.add(msgId);
      const signal = { type: MSG_LOGIN, id: msgId, auto };
      document.querySelectorAll('iframe').forEach((frame) => {
        try {
          frame.contentWindow?.postMessage(signal, '*');
        } catch (_) {}
      });

      ticks++;
      if (ticks >= maxTicks) {
        cleanup();
        if (btn) {
          btn.disabled = false;
          btn.textContent = auto ? '一键登录' : '未检测到可输入表单，请重试';
        }
      }
    };

    const timer = setInterval(attempt, 500);
    attempt();
  }

  function ensureControlBar() {
    if (!isTopWindow() || (!isCampusHost() && !isCampusSsoTopPage())) return;
    const existing = document.getElementById('campus-onekey-bar');
    if (isSuccessPage()) {
      sessionStorage.removeItem(AUTO_LOGIN_AT_KEY);
      existing?.remove();
      return;
    }
    if (!isLoginCandidatePage() || existing) return;

    const bar = document.createElement('div');
    bar.id = 'campus-onekey-bar';
    bar.style.cssText =
      'position:fixed;right:24px;bottom:24px;z-index:2147483646;' +
      'display:inline-flex;align-items:center;gap:8px;';

    const loginBtn = document.createElement('button');
    loginBtn.id = 'campus-onekey-login-btn';
    loginBtn.type = 'button';
    loginBtn.textContent = '一键登录';
    loginBtn.style.cssText =
      'padding:12px 24px;font-size:15px;font-weight:600;color:#fff;' +
      'background:linear-gradient(135deg,#00cfa9,#00becf 49%,#4798cb);' +
      'border:none;border-radius:24px;cursor:pointer;box-shadow:0 4px 16px rgba(0,0,0,.22);';
    loginBtn.addEventListener('click', () => startLoginFlow(loginBtn, { auto: false }));

    const gearBtn = document.createElement('button');
    gearBtn.type = 'button';
    gearBtn.textContent = '⚙';
    gearBtn.title = '设置账号密码与运营商';
    gearBtn.setAttribute('aria-label', '设置账号密码与运营商');
    gearBtn.style.cssText =
      'width:42px;height:42px;font-size:18px;line-height:1;color:#334155;' +
      'background:#fff;border:1px solid #cbd5e1;border-radius:50%;' +
      'cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.14);';
    gearBtn.addEventListener('click', () => openSettingsModal());

    bar.append(loginBtn, gearBtn);
    (document.body || document.documentElement).appendChild(bar);
  }

  function findConfirmButton(doc) {
    const exactTexts = ['确定', '确认', 'OK', 'Ok', 'ok', '好的'];
    const candidates = [];

    for (const el of doc.querySelectorAll('button, a, span, div')) {
      if (el.closest('#campus-onekey-bar, #campus-onekey-modal-host')) continue;
      if (el.tagName !== 'BUTTON' && el.tagName !== 'A' && el.closest('button, a')) continue;
      if (!isVisible(el)) continue;
      const text = norm(el.innerText || el.textContent);
      if (!text || text.length > 16 || /重新登录|再次登录|不同意|取消/.test(text)) continue;
      const exact = exactTexts.includes(text);
      const include = exactTexts.some((t) => text.includes(t));
      if (!exact && !include) continue;
      candidates.push({ el, text, exact, tag: el.tagName, clickable: isClickable(el) });
    }

    if (!candidates.length) return null;
    candidates.sort((a, b) => {
      const score = (x) =>
        (x.exact ? -100 : 0) +
        (x.tag === 'BUTTON' || x.tag === 'A' ? -20 : 0) +
        (x.clickable ? -10 : 50) +
        x.text.length;
      return score(a) - score(b);
    });
    return candidates[0].clickable ? candidates[0].el : null;
  }

  let serviceAttempts = 0;
  let serviceSelecting = false;
  function handleServiceSelection() {
    if (!isCampusHost()) return;
    if (serviceSelecting || sessionStorage.getItem(SERVICE_DONE_KEY)) return;
    if (!isServiceSelectionPage()) return;

    const provider = getProvider();

    serviceAttempts++;
    if (serviceAttempts > 60) return;

    const candidates = [];
    document.querySelectorAll('span, div, li, label, nz-option-item').forEach((el) => {
      if (!isVisible(el)) return;
      const text = norm(el.innerText || el.textContent);
      if (!text || !text.includes(provider) || text.length > 40) return;
      candidates.push({ el, text });
    });
    candidates.sort((a, b) => a.text.length - b.text.length);
    const svc = candidates[0];
    if (!svc) return;

    serviceSelecting = true;
    const row =
      svc.el.closest('[class*="service-box"], [class*="service-item"], [class*="service_item"]') ||
      svc.el;
    clickEl(row);

    let confirmTries = 0;
    const confirmTimer = setInterval(() => {
      confirmTries++;
      const ok = findConfirmButton(document);
      if (ok) {
        clearInterval(confirmTimer);
        clickEl(ok);
        sessionStorage.setItem(SERVICE_DONE_KEY, '1');
        serviceSelecting = false;
        return;
      }
      if (confirmTries >= 15) {
        clearInterval(confirmTimer);
        serviceSelecting = false;
      }
    }, 300);
  }

  function start() {
    listenForLoginRequest();

    if (isTopWindow() && (isCampusHost() || isCampusSsoTopPage())) {
      GM_registerMenuCommand('设置账号密码与运营商', () => openSettingsModal());
      GM_registerMenuCommand('清除已保存账号', () => {
        clearConfig();
        alert('已清除本机保存的校园网账号信息。');
      });

      let autoLoginStarted = false;
      const maybeAutoLogin = () => {
        if (autoLoginStarted || !getAutoLogin()) return;
        if (!getUsername().trim() || !getPassword()) return;
        if (isSuccessPage() || isServiceSelectionPage() || hasLoginErrorOrCaptcha(document)) return;
        const lastAt = Number(sessionStorage.getItem(AUTO_LOGIN_AT_KEY) || 0);
        if (lastAt && Date.now() - lastAt < AUTO_LOGIN_COOLDOWN_MS) return;

        const loginBtn = document.getElementById('campus-onekey-login-btn');
        if (!loginBtn) return;
        autoLoginStarted = true;
        startLoginFlow(loginBtn, { auto: true });
      };

      ensureControlBar();
      handleServiceSelection();
      maybeAutoLogin();

      let check = 0;
      const timer = setInterval(() => {
        check++;
        ensureControlBar();
        handleServiceSelection();
        maybeAutoLogin();
        if (isSuccessPage() || check > 300) {
          clearInterval(timer);
        }
      }, 1000);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
