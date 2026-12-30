/*
 * Just the Steps - panel logic.
 * Works as a Chrome popup, a Chrome side panel and a Firefox popup.
 * Reads the active tab only when the panel opens or "Scan again" is clicked.
 */
(function () {
  'use strict';

  const api = (typeof globalThis.browser !== 'undefined' && globalThis.browser && globalThis.browser.runtime)
    ? globalThis.browser
    : globalThis.chrome;
  const parser = globalThis.JustTheSteps;

  const DEFAULT_SETTINGS = { theme: 'system', keepCode: true };
  const state = {
    url: '',
    title: '',
    data: null,
    ticks: new Set(),
    settings: Object.assign({}, DEFAULT_SETTINGS),
    view: 'steps',
    scanId: 0
  };

  const $ = function (id) { return document.getElementById(id); };
  const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');

  // Runs inside the page (must not use anything from this file).
  function grabPage() {
    const body = document.body || document.documentElement;
    return {
      title: document.title || '',
      url: location.href,
      html: body ? body.outerHTML : ''
    };
  }

  // ---------- settings and theme ----------

  async function loadSettings() {
    try {
      const res = await api.storage.local.get({ settings: DEFAULT_SETTINGS });
      const s = res && res.settings ? res.settings : {};
      state.settings = {
        theme: (s.theme === 'light' || s.theme === 'dark' || s.theme === 'system') ? s.theme : 'system',
        keepCode: s.keepCode !== false
      };
    } catch (e) {
      state.settings = Object.assign({}, DEFAULT_SETTINGS);
    }
  }

  async function saveSettings() {
    try {
      await api.storage.local.set({ settings: state.settings });
    } catch (e) { /* storage is optional for the panel to work */ }
  }

  function applyTheme() {
    const pref = state.settings.theme;
    const dark = pref === 'dark' || (pref === 'system' && darkQuery.matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  }

  function syncSettingsUI() {
    const radios = document.querySelectorAll('input[name="theme"]');
    radios.forEach(function (r) { r.checked = r.value === state.settings.theme; });
    $('keep-code').checked = state.settings.keepCode;
  }

  // ---------- ticks (saved per page address) ----------

  function ticksKey() { return 'ticks:' + state.url; }
  function stripHash(url) { return String(url || '').split('#')[0]; }
  function hostOf(url) {
    try { return new URL(url).host; } catch (e) { return ''; }
  }

  async function loadTicks() {
    state.ticks = new Set();
    if (!state.url) return;
    try {
      const key = ticksKey();
      const res = await api.storage.local.get(key);
      const arr = res && res[key];
      if (Array.isArray(arr)) {
        state.ticks = new Set(arr.filter(function (n) { return Number.isInteger(n) && n >= 0; }));
      }
    } catch (e) { state.ticks = new Set(); }
  }

  async function saveTicks() {
    if (!state.url) return;
    try {
      const payload = {};
      payload[ticksKey()] = Array.from(state.ticks).sort(function (a, b) { return a - b; });
      await api.storage.local.set(payload);
    } catch (e) { /* ignore quota or private mode errors */ }
  }

  // ---------- clipboard and toast ----------

  let toastTimer = 0;
  function toast(message) {
    const el = $('toast');
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 1800);
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (e) {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.top = '0';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        ta.remove();
        return ok;
      } catch (e2) {
        return false;
      }
    }
  }

  async function copyTextWithFeedback(text, button, doneLabel) {
    const ok = await copyText(text);
    if (ok && button && doneLabel) {
      const old = button.textContent;
      button.textContent = doneLabel;
      clearTimeout(button._resetTimer);
      button._resetTimer = setTimeout(function () { button.textContent = old; }, 1500);
    }
    return ok;
  }

  // ---------- rendering ----------

  function setStatus(message) {
    const el = $('status');
    if (!message) { el.hidden = true; el.textContent = ''; return; }
    el.hidden = false;
    el.textContent = message;
  }

  function renderMeta() {
    $('page-title').textContent = state.title || '';
    const host = hostOf(state.url);
    $('page-host').textContent = host ? host : (state.url || '');
  }

  function updateProgress() {
    const el = $('progress');
    const total = state.data ? state.data.steps.length : 0;
    if (!total) { el.hidden = true; el.textContent = ''; return; }
    const done = state.data.steps.reduce(function (n, _, i) { return n + (state.ticks.has(i) ? 1 : 0); }, 0);
    el.hidden = false;
    el.textContent = done + ' of ' + total + (done === 1 ? ' step done' : ' steps done');
  }

  function buildCodeBox(code) {
    const box = document.createElement('div');
    box.className = 'code-box';

    const head = document.createElement('div');
    head.className = 'code-head';

    const label = document.createElement('span');
    label.className = 'code-label';
    label.textContent = 'Code';

    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'btn btn-small';
    copy.textContent = 'Copy code';
    copy.setAttribute('aria-label', 'Copy this code block');
    copy.addEventListener('click', function () {
      copyTextWithFeedback(code, copy, 'Copied').then(function (ok) {
        if (!ok) toast('Could not copy the code.');
      });
    });

    const pre = document.createElement('pre');
    pre.className = 'code';
    pre.tabIndex = 0;
    const codeEl = document.createElement('code');
    codeEl.textContent = code;
    pre.appendChild(codeEl);

    head.appendChild(label);
    head.appendChild(copy);
    box.appendChild(head);
    box.appendChild(pre);
    return box;
  }

  function buildStep(step, index) {
    const li = document.createElement('li');
    li.className = 'step';
    const done = state.ticks.has(index);
    if (done) li.classList.add('done');

    const check = document.createElement('label');
    check.className = 'step-check';

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = done;
    cb.dataset.index = String(index);
    cb.setAttribute('aria-label', 'Step ' + (index + 1) + ' done');

    const num = document.createElement('span');
    num.className = 'step-num';
    num.setAttribute('aria-hidden', 'true');
    num.textContent = String(index + 1);

    check.appendChild(cb);
    check.appendChild(num);

    const body = document.createElement('div');
    body.className = 'step-body';

    if (step.text) {
      const p = document.createElement('p');
      p.className = 'step-text';
      p.textContent = step.text;
      body.appendChild(p);
    }

    if (step.sub && step.sub.length) {
      const ul = document.createElement('ul');
      ul.className = 'substeps';
      step.sub.forEach(function (s) {
        const item = document.createElement('li');
        item.textContent = s;
        ul.appendChild(item);
      });
      body.appendChild(ul);
    }

    if (state.settings.keepCode && step.code && step.code.length) {
      step.code.forEach(function (code) { body.appendChild(buildCodeBox(code)); });
    }

    li.appendChild(check);
    li.appendChild(body);
    return li;
  }

  function renderSteps() {
    const list = $('steps');
    list.textContent = '';
    const steps = state.data ? state.data.steps : [];
    const frag = document.createDocumentFragment();
    steps.forEach(function (step, i) { frag.appendChild(buildStep(step, i)); });
    list.appendChild(frag);
    updateProgress();
  }

  function summaryBlock(title) {
    const wrap = document.createElement('div');
    wrap.className = 'summary-block';
    const h = document.createElement('h3');
    h.textContent = title;
    wrap.appendChild(h);
    return wrap;
  }

  function renderSummary() {
    const box = $('summary');
    box.textContent = '';
    const data = state.data || { headings: [], links: [] };

    const titleBlock = summaryBlock('Page title');
    const tp = document.createElement('p');
    tp.textContent = state.title || '(no title)';
    titleBlock.appendChild(tp);
    box.appendChild(titleBlock);

    if (data.headings && data.headings.length) {
      const block = summaryBlock('Headings on this page');
      const ul = document.createElement('ul');
      data.headings.forEach(function (text) {
        const li = document.createElement('li');
        li.textContent = text;
        ul.appendChild(li);
      });
      block.appendChild(ul);
      box.appendChild(block);
    }

    if (data.links && data.links.length) {
      const block = summaryBlock('Links on this page');
      const ul = document.createElement('ul');
      data.links.forEach(function (link) {
        const li = document.createElement('li');
        const text = document.createElement('span');
        text.textContent = link.text;
        li.appendChild(text);
        if (/^https?:\/\//i.test(link.href)) {
          const a = document.createElement('a');
          a.href = link.href;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          a.textContent = link.href;
          a.className = 'summary-url';
          li.appendChild(a);
        } else {
          const span = document.createElement('span');
          span.className = 'summary-url';
          span.textContent = link.href;
          li.appendChild(span);
        }
        ul.appendChild(li);
      });
      block.appendChild(ul);
      box.appendChild(block);
    }

    if (!(data.headings && data.headings.length) && !(data.links && data.links.length)) {
      const block = summaryBlock('Other content');
      const p = document.createElement('p');
      p.textContent = 'No headings or links were found in the readable part of this page.';
      block.appendChild(p);
      box.appendChild(block);
    }
  }

  function showEmpty(title, text, withSummary) {
    $('empty-title').textContent = title;
    $('empty-text').textContent = text;
    $('summary').hidden = !withSummary;
    if (withSummary) renderSummary();
    $('empty').hidden = false;
  }

  // mode: 'ok' | 'none' | 'restricted' | 'blocked'
  function render(mode) {
    setStatus('');
    $('empty').hidden = true;
    const hasSteps = mode === 'ok' && state.data && state.data.steps.length > 0;
    $('toolbar').hidden = false;
    $('btn-copy-all').disabled = !hasSteps;
    $('steps').hidden = !hasSteps;

    if (hasSteps) {
      renderSteps();
      return;
    }

    $('progress').hidden = true;
    $('steps').textContent = '';

    if (mode === 'none') {
      showEmpty(
        'No steps found on this page',
        'This page may not use numbered steps. Below is a short summary of what the page does have, so you are not left with a blank panel.',
        true
      );
    } else if (mode === 'restricted') {
      showEmpty(
        'This page cannot be read',
        'Browsers do not let extensions read their own pages, like chrome:// pages and add-on stores. Open a normal web page, then click Just the Steps again.',
        true
      );
    } else {
      showEmpty(
        'This page is blocked',
        'The browser did not let Just the Steps read this tab. It may be a PDF viewer, a store page or a browser error page. Open a normal web page and try again.',
        true
      );
    }
  }

  // ---------- scanning the active tab ----------

  async function scan() {
    const myScan = ++state.scanId;
    $('empty').hidden = true;
    $('toolbar').hidden = true;
    $('steps').hidden = true;
    $('progress').hidden = true;
    $('steps').textContent = '';
    setStatus('Reading the page\u2026');

    let tab = null;
    try {
      const tabs = await api.tabs.query({ active: true, currentWindow: true });
      tab = tabs && tabs[0] ? tabs[0] : null;
    } catch (e) {
      tab = null;
    }
    if (myScan !== state.scanId) return;
    if (!tab) {
      state.data = { steps: [], headings: [], links: [] };
      state.title = '';
      state.url = '';
      renderMeta();
      render('blocked');
      return;
    }

    state.url = stripHash(tab.url || '');
    state.title = tab.title || '';
    state.data = { steps: [], headings: [], links: [] };
    renderMeta();
    await loadTicks();
    if (myScan !== state.scanId) return;

    if (!/^(https?|file):/i.test(tab.url || '')) {
      render('restricted');
      return;
    }

    let page = null;
    try {
      const results = await api.scripting.executeScript({ target: { tabId: tab.id }, func: grabPage });
      page = results && results[0] ? results[0].result : null;
    } catch (e) {
      page = null;
    }
    if (myScan !== state.scanId) return;

    if (!page || typeof page.html !== 'string') {
      render('blocked');
      return;
    }

    state.title = page.title || state.title;
    state.url = stripHash(page.url || tab.url || '');
    renderMeta();

    let data;
    try {
      data = parser.extract(page.html);
    } catch (e) {
      data = { steps: [], source: null, headings: [], links: [] };
    }
    if (myScan !== state.scanId) return;

    state.data = data;
    await loadTicks();
    if (myScan !== state.scanId) return;
    render(data.steps.length ? 'ok' : 'none');
  }

  // ---------- views and events ----------

  function showView(name) {
    state.view = name;
    ['steps', 'how', 'settings'].forEach(function (v) { $('view-' + v).hidden = v !== name; });
    $('btn-how').setAttribute('aria-pressed', String(name === 'how'));
    $('btn-settings').setAttribute('aria-pressed', String(name === 'settings'));
    if (name === 'settings') syncSettingsUI();
    window.scrollTo(0, 0);
  }

  function toggleView(name) {
    showView(state.view === name ? 'steps' : name);
  }

  async function openSidePanel() {
    try {
      const win = await api.windows.getCurrent();
      await api.sidePanel.open({ windowId: win.id });
      if (document.documentElement.dataset.context === 'popup') window.close();
    } catch (e) {
      toast('Could not open the side panel.');
    }
  }

  function detectContext() {
    let isSide = window.innerWidth > 420;
    const btn = $('btn-side');
    if (!api.sidePanel || !api.sidePanel.open) {
      btn.hidden = true;
    } else if (api.runtime && api.runtime.getContexts) {
      api.runtime.getContexts({ contextTypes: ['SIDE_PANEL'] }).then(function (contexts) {
        const inSide = (contexts || []).some(function (c) {
          return String(c.documentUrl || '').indexOf('panel.html') !== -1;
        });
        if (inSide) document.documentElement.dataset.context = 'side';
        btn.hidden = inSide;
      }).catch(function () { /* keep the button */ });
    }
    document.documentElement.dataset.context = isSide ? 'side' : 'popup';
  }

  function bindEvents() {
    $('btn-copy-all').addEventListener('click', async function () {
      const steps = state.data ? state.data.steps : [];
      if (!steps.length) return;
      const text = parser.formatForCopy(steps, state.title, { keepCode: state.settings.keepCode });
      const ok = await copyText(text);
      if (ok) {
        toast('Copied ' + steps.length + (steps.length === 1 ? ' step' : ' steps'));
      } else {
        toast('Could not copy. Select the steps and copy them by hand.');
      }
    });

    $('btn-rescan').addEventListener('click', function () {
      showView('steps');
      scan();
    });

    $('btn-side').addEventListener('click', openSidePanel);
    $('btn-how').addEventListener('click', function () { toggleView('how'); });
    $('btn-settings').addEventListener('click', function () { toggleView('settings'); });

    $('steps').addEventListener('change', function (ev) {
      const cb = ev.target;
      if (!cb || cb.type !== 'checkbox') return;
      const idx = Number(cb.dataset.index);
      if (!Number.isInteger(idx)) return;
      if (cb.checked) state.ticks.add(idx);
      else state.ticks.delete(idx);
      const li = cb.closest ? cb.closest('.step') : null;
      if (li) li.classList.toggle('done', cb.checked);
      saveTicks();
      updateProgress();
    });

    document.querySelectorAll('input[name="theme"]').forEach(function (radio) {
      radio.addEventListener('change', function () {
        if (!radio.checked) return;
        state.settings.theme = radio.value;
        applyTheme();
        saveSettings();
      });
    });

    $('keep-code').addEventListener('change', function (ev) {
      state.settings.keepCode = Boolean(ev.target.checked);
      saveSettings();
      if (state.view === 'steps' && state.data && state.data.steps.length) renderSteps();
    });

    if (darkQuery.addEventListener) {
      darkQuery.addEventListener('change', applyTheme);
    } else if (darkQuery.addListener) {
      darkQuery.addListener(applyTheme);
    }
  }

  async function init() {
    detectContext();
    await loadSettings();
    applyTheme();
    bindEvents();
    syncSettingsUI();
    await scan();
  }

  init();
})();
