(function () {
  const GAS_WEBAPP_URL = 'https://script.google.com/macros/s/AKfycbzh-dqt3fzkoToOOHANsu32g53psxnWVtXubTgXyinoHW6jt_uWu1p5CE_QCiQ8iqhf/exec';

  const AUTH_STORAGE_KEY = 'libteacher_study_session_v2';
  const MYBOX_INDEX_DATA_KEY = 'mybox_files_index';
  const LOCAL_CACHE_PREFIX = 'libteacher_cache_v2_';
  const VIEW_STATE_STORAGE_KEY = 'libteacher_study_view_state_v2';
  const THEME_STORAGE_KEY = 'libteacher_theme_mode_v1';
  const FROG_STORAGE_KEY = 'libteacher_frog_mode_v1';
  const MYBOX_FOLDER_PATH = '/study';
  const SYNC_CHANNEL_NAME = 'libteacher_study_sync_v2';
  const API_TIMEOUT_MS = 25000;
  const GET_SAFE_URL_LEN = 1400;
  const TEXT_CHUNK_SIZE = 240;

  const AUTH_EXPIRED_CODE_RE = /^(UNAUTHORIZED|UNAUTHENTICATED|SESSION_EXPIRED|INVALID_SESSION|EXPIRED_SESSION|TOKEN_EXPIRED|INVALID_TOKEN|EXPIRED_TOKEN|INVALID_AUTH|TOKEN_REQUIRED|SESSION_REQUIRED|NEED_LOGIN|AUTH_REQUIRED)$/i;
  const AUTH_EXPIRED_MSG_RE = /(세션.{0,12}(만료|종료|없|유효|오류|불일치)|토큰.{0,12}(만료|종료|없|유효|오류|불일치)|(유효하지\s*않은|만료된|잘못된)\s*(세션|토큰|인증)|인증.{0,8}(만료|필요)|로그인.{0,6}만료|로그인.{0,3}필요|다시\s*로그인|session\s*(expired|invalid|missing|not\s*found)|token\s*(expired|invalid|missing|not\s*found)|unauthorized|unauthenticated)/i;
  const SCROLL_KEYS = new Set([
    'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
    'PageUp', 'PageDown', 'Home', 'End', ' ', 'Spacebar'
  ]);

  const syncChannel = typeof BroadcastChannel !== 'undefined'
    ? new BroadcastChannel(SYNC_CHANNEL_NAME)
    : null;

  let activeLoadingToast = null;
  let lastSyncLabel = '대기 중';
  let __scrollSaveTimer = null;
  let __scrollRestoreTimer = null;
  let __scrollRestoreRaf = null;
  let __lastProgrammaticScrollAt = 0;
  let isRedirectingToLogin = false;
  let menuMountObserver = null;
  let menuMountTimer = null;

  /* ----------------------------------------------------------------------
     테마(☀️ 라이트 / 🌙 다크) & 개굴개굴 모드(🐸 개굴개굴) - 루프 차단형
     ---------------------------------------------------------------------- */
  const frogNodeMap = new WeakMap();
  let frogObserver = null;
  let frogApplying = false;
  let frogQueueTimer = null;
  const frogPendingRoots = new Set();

  function isDarkMode() {
    try {
      return localStorage.getItem(THEME_STORAGE_KEY) === 'dark';
    } catch (_) {
      return false;
    }
  }

  function isFrogMode() {
    try {
      return localStorage.getItem(FROG_STORAGE_KEY) === '1';
    } catch (_) {
      return false;
    }
  }

  function transformFrogText(raw) {
    const str = String(raw == null ? '' : raw);
    if (!str || !/\S/.test(str)) return str;

    const compactLen = str.replace(/\s+/g, '').length;
    const longSentence = compactLen >= 18;
    let seq = 0;

    return str.replace(/(\s+)|(\S+)/g, (_, spaces, word) => {
      if (spaces) return spaces;
      const len = Array.from(word).length;
      let built = '';
      for (let i = 0; i < len; i++) {
        built += (seq % 2 === 0) ? '개' : '굴';
        seq += 1;
        if (len >= 6 && i === Math.floor(len / 2) - 1) {
          built += '♪';
        }
      }
      if (longSentence && len >= 3 && !built.endsWith('♪')) {
        built += '♪';
      }
      return built;
    });
  }

  function shouldSkipFrogNode(node) {
    if (!node || node.nodeType !== 3) return true;
    const el = node.parentElement;
    if (!el) return true;
    if (el.closest('[data-no-frog="1"], #libDisplaySwitcher, .nb-menu-display-group, script, style, noscript, textarea, input, select, option')) {
      return true;
    }
    return Boolean(el.isContentEditable);
  }

  function processFrogTextNode(node, enabled) {
    if (shouldSkipFrogNode(node)) return;
    const cur = node.nodeValue;
    if (cur == null) return;

    const prev = frogNodeMap.get(node);
    if (prev && cur === prev.transformed) {
      if (!enabled && node.nodeValue !== prev.original) {
        node.nodeValue = prev.original;
      }
      return;
    }

    const original = cur;
    const transformed = enabled ? transformFrogText(original) : original;
    frogNodeMap.set(node, { original, transformed });
    if (node.nodeValue !== transformed) {
      node.nodeValue = transformed;
    }
  }

  function pauseFrogObserver() {
    if (frogObserver) frogObserver.disconnect();
  }

  function resumeFrogObserver() {
    if (!frogObserver || !document.body) return;
    frogObserver.observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true
    });
  }

  function runFrogScanNow(rootNode) {
    if (!document.body || frogApplying) return;
    frogApplying = true;
    pauseFrogObserver();
    try {
      const enabled = isFrogMode();
      document.body.classList.toggle('mode-frog', enabled);
      const root = (rootNode && rootNode.isConnected) ? rootNode : document.body;

      if (root.nodeType === 3) {
        processFrogTextNode(root, enabled);
      } else if (root.nodeType === 1) {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let n;
        let visited = 0;
        while ((n = walker.nextNode())) {
          processFrogTextNode(n, enabled);
          visited += 1;
          if (visited > 4000) break;
        }
      }
    } finally {
      frogApplying = false;
      if (isFrogMode()) resumeFrogObserver();
    }
  }

  function flushFrogQueue() {
    frogQueueTimer = null;
    if (!document.body || frogApplying) return;
    const roots = Array.from(frogPendingRoots);
    frogPendingRoots.clear();

    if (!roots.length || roots.includes(document.body)) {
      runFrogScanNow(document.body);
      return;
    }

    frogApplying = true;
    pauseFrogObserver();
    try {
      const enabled = isFrogMode();
      document.body.classList.toggle('mode-frog', enabled);
      let visited = 0;
      for (let i = 0; i < roots.length; i++) {
        const r = roots[i];
        if (!r || !r.isConnected) continue;
        if (r.nodeType === 3) {
          processFrogTextNode(r, enabled);
          visited += 1;
        } else if (r.nodeType === 1) {
          const walker = document.createTreeWalker(r, NodeFilter.SHOW_TEXT);
          let n;
          while ((n = walker.nextNode())) {
            processFrogTextNode(n, enabled);
            visited += 1;
            if (visited > 4000) break;
          }
        }
        if (visited > 4000) break;
      }
    } finally {
      frogApplying = false;
      if (isFrogMode()) resumeFrogObserver();
    }
  }

  function scheduleFrogScan(rootNode) {
    if (!isFrogMode() || !document.body) return;
    frogPendingRoots.add(rootNode || document.body);
    if (frogQueueTimer !== null) return;
    frogQueueTimer = setTimeout(flushFrogQueue, 30);
  }

  function ensureFrogObserver() {
    if (frogObserver || typeof MutationObserver === 'undefined' || !document.body) return;
    frogObserver = new MutationObserver((mutations) => {
      if (frogApplying || !isFrogMode()) return;
      for (let i = 0; i < mutations.length; i++) {
        const m = mutations[i];
        if (m.type === 'characterData' && m.target) {
          const prev = frogNodeMap.get(m.target);
          if (prev && m.target.nodeValue === prev.transformed) continue;
          frogPendingRoots.add(m.target);
        } else if (m.addedNodes && m.addedNodes.length) {
          for (let j = 0; j < m.addedNodes.length; j++) {
            const added = m.addedNodes[j];
            if (!added) continue;
            if (added.nodeType === 3 || added.nodeType === 1) {
              frogPendingRoots.add(added);
            }
          }
        }
      }
      if (frogPendingRoots.size > 0 && frogQueueTimer === null) {
        frogQueueTimer = setTimeout(flushFrogQueue, 30);
      }
    });
    if (isFrogMode()) resumeFrogObserver();
  }

  function applyThemeMode(dark) {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, dark ? 'dark' : 'light');
    } catch (_) {}
    document.documentElement.classList.toggle('theme-dark', Boolean(dark));
    if (document.body) {
      document.body.classList.toggle('theme-dark', Boolean(dark));
    }
    if (window.InterviewApp && window.InterviewApp.SceneCore && typeof window.InterviewApp.SceneCore.setDarkMode === 'function') {
      try {
        window.InterviewApp.SceneCore.setDarkMode(Boolean(dark));
      } catch (_) {}
    }
    syncDisplaySwitcherButtons();
  }

  function setFrogMode(enabled) {
    const next = Boolean(enabled);
    try {
      localStorage.setItem(FROG_STORAGE_KEY, next ? '1' : '0');
    } catch (_) {}
    frogPendingRoots.clear();
    if (frogQueueTimer !== null) {
      clearTimeout(frogQueueTimer);
      frogQueueTimer = null;
    }
    runFrogScanNow(document.body);
    syncDisplaySwitcherButtons();
  }

  function setLabeledButtonContent(btn, emoji, label) {
    btn.textContent = '';
    const icon = document.createElement('span');
    icon.className = 'nb-btn-emoji';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = emoji;

    const text = document.createElement('span');
    text.className = 'nb-btn-label';
    text.textContent = label;

    btn.appendChild(icon);
    btn.appendChild(text);
  }

  function findHamburgerMenuContainer() {
    const selectors = [
      '#topbarMoreMenu',
      '#topbarMorePopover',
      '#topbarMenuPopover',
      '#topbarPopover',
      '#hamburgerMenu',
      '#navDrawer',
      '[data-topbar-more-menu]',
      '[data-more-menu]',
      '.topbar-more-menu',
      '.more-menu-popover',
      '.menu-popover'
    ];
    for (let i = 0; i < selectors.length; i++) {
      const el = document.querySelector(selectors[i]);
      if (el) return el;
    }

    const moreBtn = document.getElementById('topbarMoreBtn') ||
      document.querySelector('[aria-controls*="more" i], [aria-controls*="menu" i], .hamburger-btn, .menu-toggle-btn');
    if (moreBtn) {
      const controlledId = moreBtn.getAttribute('aria-controls');
      if (controlledId) {
        const controlledEl = document.getElementById(controlledId);
        if (controlledEl) return controlledEl;
      }
      const parent = moreBtn.parentElement;
      if (parent) {
        const siblingMenu = parent.querySelector('[role="menu"], .dropdown-menu, .popover-menu, .menu-list');
        if (siblingMenu) return siblingMenu;
      }
    }
    return null;
  }

  function createDisplayControlButton(id, className, onClick) {
    const btn = document.createElement('button');
    btn.id = id;
    btn.type = 'button';
    btn.className = className;
    btn.setAttribute('data-no-frog', '1');
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      onClick();
    });
    return btn;
  }

  function syncDisplaySwitcherButtons() {
    const dark = isDarkMode();
    const frog = isFrogMode();
    const themeBtns = document.querySelectorAll('#libGlobalThemeBtn, [data-nb-display-btn="theme"]');
    const frogBtns = document.querySelectorAll('#libGlobalFrogBtn, [data-nb-display-btn="frog"]');

    themeBtns.forEach((themeBtn) => {
      setLabeledButtonContent(themeBtn, dark ? '☀️' : '🌙', dark ? '라이트' : '다크');
      themeBtn.title = dark ? '라이트 모드로 전환' : '다크 모드로 전환';
      themeBtn.setAttribute('aria-label', dark ? '라이트 모드' : '다크 모드');
      themeBtn.setAttribute('aria-pressed', String(dark));
      themeBtn.classList.toggle('is-active', dark);
    });

    frogBtns.forEach((frogBtn) => {
      setLabeledButtonContent(frogBtn, '🐸', '개굴개굴');
      frogBtn.title = frog ? '개굴개굴 모드 끄기' : '개굴개굴 모드 켜기';
      frogBtn.setAttribute('aria-label', frog ? '개굴개굴 모드 끄기' : '개굴개굴 모드 켜기');
      frogBtn.setAttribute('aria-pressed', String(frog));
      frogBtn.classList.toggle('is-frog-active', frog);
    });
  }

  function injectDisplaySwitcherStyles() {
    if (document.getElementById('libDisplaySwitcherStyle')) return;
    const style = document.createElement('style');
    style.id = 'libDisplaySwitcherStyle';
    style.textContent = [
      /* 햄버거/메뉴 팝오버 내부 표시 설정 그룹 */
      '.nb-menu-display-group{display:flex;flex-direction:column;gap:6px;padding:8px;margin-top:6px;border-top:2px solid #111111;background:#fffdf8;}',
      '.nb-menu-display-row{display:grid;grid-template-columns:1fr 1fr;gap:6px;}',
      '.nb-menu-display-btn{background:#ffffff;color:#111111;border:2px solid #111111;box-shadow:2.5px 2.5px 0 #111111;min-height:34px;padding:6px 8px;gap:5px;font-family:inherit;font-size:0.82rem;font-weight:900;border-radius:0;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;line-height:1;white-space:nowrap;}',
      '.nb-menu-display-btn:hover{transform:translate(-1px,-1px);box-shadow:3.5px 3.5px 0 #111111;}',
      '.nb-menu-display-btn.is-active{background:#ffe666;color:#111111;}',
      '.nb-menu-display-btn.is-frog-active{background:#2f9e44;color:#ffffff;border-color:#111111;}',

      /* 메뉴 버튼이 없는 페이지용 우상단 폴백 */
      '#libDisplaySwitcher{position:fixed;top:12px;right:12px;z-index:10050;display:inline-flex;gap:6px;align-items:center;pointer-events:auto;max-width:calc(100vw - 24px);}',
      '#libDisplaySwitcher .nb-switch-btn{background:#ffffff;color:#111111;border:2.5px solid #111111;box-shadow:3px 3px 0 #111111;height:36px;padding:0 10px;gap:5px;font-family:inherit;font-size:0.86rem;font-weight:900;border-radius:0;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;line-height:1;white-space:nowrap;flex-shrink:0;}',
      '#libDisplaySwitcher .nb-switch-btn:hover{transform:translate(-1px,-1px);box-shadow:4px 4px 0 #111111;}',
      '#libDisplaySwitcher .nb-switch-btn.is-active{background:#ffe666;color:#111111;}',
      '#libDisplaySwitcher .nb-switch-btn.is-frog-active{background:#2f9e44;color:#ffffff;border-color:#111111;}',
      '.nb-btn-emoji{font-size:1rem;line-height:1;}',
      '.nb-btn-label{letter-spacing:-0.02em;}',

      /* 다크 모드 전역 기본 */
      'html.theme-dark,html.theme-dark body,body.theme-dark{background-color:#121212 !important;color:#f5f5f5 !important;background-image:radial-gradient(rgba(255,230,102,0.14) 1.5px,transparent 1.5px) !important;background-size:18px 18px !important;}',

      /* 다크 모드: 헤더 제목 가독성 */
      'body.theme-dark header h1,body.theme-dark .brand-title,body.theme-dark .app-title{color:#111111 !important;}',

      /* 다크 모드: 카드 / 패널 / 모달 / 섹션 / 탭 / 달력 컨테이너 일괄 어둡게 */
      'body.theme-dark main > section,body.theme-dark section,body.theme-dark article,body.theme-dark aside,body.theme-dark .card,body.theme-dark .panel,body.theme-dark .box,body.theme-dark .widget,body.theme-dark .modal-content,body.theme-dark .nb-panel,body.theme-dark .calendar-card,body.theme-dark .calendar-wrap,body.theme-dark .schedule-panel,body.theme-dark .feed-card,body.theme-dark .tab-card,body.theme-dark .pie-card,body.theme-dark .pie-grid > div,body.theme-dark .day-cell,body.theme-dark .cal-cell,body.theme-dark .calendar-grid > div{background:#1b1b1b !important;color:#f5f5f5 !important;border-color:#ffe666 !important;box-shadow:5px 5px 0 rgba(255,230,102,0.28) !important;}',

      /* 다크 모드: 이전/다음 달 비활성 칸 */
      'body.theme-dark .day-cell.other-month,body.theme-dark .cal-cell.muted,body.theme-dark .other-month{background:#141414 !important;color:#777777 !important;}',

      /* 다크 모드: 선택된 오늘 날짜 / 강조 탭은 노란색 유지 */
      'body.theme-dark .day-cell.today,body.theme-dark .day-cell.selected,body.theme-dark .cal-cell.is-today,body.theme-dark .is-active,body.theme-dark .active{background:#ffe666 !important;color:#111111 !important;border-color:#111111 !important;}',

      /* 다크 모드: 일반 버튼 */
      'body.theme-dark button:not(#libGlobalFrogBtn):not([data-nb-display-btn="frog"]):not(.is-active):not(.active):not(.btn-primary):not(.btn-danger):not([style*="#e03131"]){background:#242424 !important;color:#f5f5f5 !important;border-color:#ffe666 !important;box-shadow:3px 3px 0 rgba(255,230,102,0.35) !important;}',

      /* 다크 모드: 입력 폼 요소 */
      'body.theme-dark input:not([type="checkbox"]):not([type="radio"]),body.theme-dark select,body.theme-dark textarea{background:#262626 !important;color:#f5f5f5 !important;border-color:#ffe666 !important;}',
      'body.theme-dark input::placeholder,body.theme-dark textarea::placeholder{color:#a8a8a8 !important;}',
      'body.theme-dark input[type="date"],body.theme-dark input[type="time"]{color-scheme:dark;}',

      /* 다크 모드: 메뉴 내 그룹 및 전환 버튼 */
      'body.theme-dark .nb-menu-display-group{background:#1a1a1a !important;border-color:#ffe666 !important;}',
      'body.theme-dark .nb-menu-display-btn,body.theme-dark #libDisplaySwitcher .nb-switch-btn{background:#1e1e1e !important;color:#ffffff !important;border-color:#ffe666 !important;box-shadow:3px 3px 0 #ffe666 !important;}',
      'body.theme-dark .nb-menu-display-btn.is-active,body.theme-dark #libDisplaySwitcher .nb-switch-btn.is-active{background:#ffe666 !important;color:#111111 !important;border-color:#111111 !important;}',
      'body.theme-dark .nb-menu-display-btn.is-frog-active,body.theme-dark #libDisplaySwitcher .nb-switch-btn.is-frog-active{background:#2f9e44 !important;color:#ffffff !important;border-color:#ffffff !important;}'
    ].join('\n');
    (document.head || document.documentElement).appendChild(style);
  }

  function ensureHamburgerMenuObserver() {
    if (menuMountObserver || typeof MutationObserver === 'undefined' || !document.body) return;
    menuMountObserver = new MutationObserver(() => {
      if (menuMountTimer !== null) return;
      menuMountTimer = setTimeout(() => {
        menuMountTimer = null;
        ensureGlobalDisplayControls();
      }, 60);
    });
    menuMountObserver.observe(document.body, {
      subtree: true,
      childList: true
    });
  }

  function ensureGlobalDisplayControls() {
    if (!document.body) return;
    injectDisplaySwitcherStyles();
    ensureHamburgerMenuObserver();

    const menuContainer = findHamburgerMenuContainer();
    const fallbackHost = document.getElementById('libDisplaySwitcher');

    if (menuContainer) {
      if (fallbackHost) fallbackHost.remove();

      let group = menuContainer.querySelector('.nb-menu-display-group');
      if (!group) {
        group = document.createElement('div');
        group.className = 'nb-menu-display-group';
        group.setAttribute('data-no-frog', '1');

        const row = document.createElement('div');
        row.className = 'nb-menu-display-row';

        const themeBtn = createDisplayControlButton(
          'libGlobalThemeBtn',
          'nb-menu-display-btn',
          () => applyThemeMode(!isDarkMode())
        );
        themeBtn.setAttribute('data-nb-display-btn', 'theme');

        const frogBtn = createDisplayControlButton(
          'libGlobalFrogBtn',
          'nb-menu-display-btn',
          () => setFrogMode(!isFrogMode())
        );
        frogBtn.setAttribute('data-nb-display-btn', 'frog');

        row.appendChild(themeBtn);
        row.appendChild(frogBtn);
        group.appendChild(row);
        menuContainer.appendChild(group);
      }
    } else {
      let host = fallbackHost;
      if (!host) {
        host = document.createElement('div');
        host.id = 'libDisplaySwitcher';
        host.setAttribute('data-no-frog', '1');
        document.body.appendChild(host);
      }
      host.style.display = 'inline-flex';
      host.style.visibility = 'visible';

      if (!document.getElementById('libGlobalThemeBtn')) {
        const themeBtn = createDisplayControlButton(
          'libGlobalThemeBtn',
          'nb-switch-btn',
          () => applyThemeMode(!isDarkMode())
        );
        themeBtn.setAttribute('data-nb-display-btn', 'theme');
        host.appendChild(themeBtn);
      }

      if (!document.getElementById('libGlobalFrogBtn')) {
        const frogBtn = createDisplayControlButton(
          'libGlobalFrogBtn',
          'nb-switch-btn',
          () => setFrogMode(!isFrogMode())
        );
        frogBtn.setAttribute('data-nb-display-btn', 'frog');
        host.appendChild(frogBtn);
      }
    }

    syncDisplaySwitcherButtons();
    applyThemeMode(isDarkMode());
    ensureFrogObserver();
    if (isFrogMode()) {
      scheduleFrogScan(document.body);
    }
  }

  if (typeof window.__userScrolledSinceLoad !== 'boolean') {
    window.__userScrolledSinceLoad = false;
  }

  function hasUserScrolled() {
    return Boolean(window.__userScrolledSinceLoad);
  }

  function cancelScrollRestore() {
    if (__scrollRestoreRaf !== null) {
      cancelAnimationFrame(__scrollRestoreRaf);
      __scrollRestoreRaf = null;
    }
    if (__scrollRestoreTimer !== null) {
      clearTimeout(__scrollRestoreTimer);
      __scrollRestoreTimer = null;
    }
  }

  function markUserScrolled() {
    window.__userScrolledSinceLoad = true;
    __lastProgrammaticScrollAt = 0;
    cancelScrollRestore();
  }

  ['wheel', 'touchstart', 'touchmove', 'pointerdown'].forEach((evt) => {
    window.addEventListener(evt, markUserScrolled, { passive: true, capture: true, once: true });
  });

  window.addEventListener('keydown', (e) => {
    if (hasUserScrolled()) return;
    if (SCROLL_KEYS.has(e.key)) {
      markUserScrolled();
    }
  }, { passive: true, capture: true });

  function isAuthExpiredResponse(target) {
    if (!target) return false;
    if (typeof target === 'string') {
      return AUTH_EXPIRED_MSG_RE.test(target);
    }
    if (
      target.expired === true ||
      target.needLogin === true ||
      target.authError === true ||
      target.valid === false
    ) {
      return true;
    }
    const httpStatus = Number(target.httpStatus ?? target.status ?? target.statusCode ?? 0);
    if (httpStatus === 401) {
      return true;
    }
    const code = String(target.code ?? target.errorCode ?? '').trim();
    if (code && AUTH_EXPIRED_CODE_RE.test(code)) {
      return true;
    }
    const msg = String(target.error ?? target.message ?? '').trim();
    return msg ? AUTH_EXPIRED_MSG_RE.test(msg) : false;
  }

  function isLoginPage() {
    const page = (window.location.pathname || '').split('/').pop() || 'index.html';
    return page === 'index.html' || page === '';
  }

  function forceRedirectToLogin() {
    if (isRedirectingToLogin) return;
    cancelScrollRestore();
    hideLoadingNotice();
    clearSession();
    if (isLoginPage()) {
      return;
    }
    isRedirectingToLogin = true;
    window.location.replace('index.html?needLogin=1');
  }

  function handleAuthExpiredAndAbort(res) {
    forceRedirectToLogin();
    if (isRedirectingToLogin) {
      return new Promise(() => {});
    }
    return Promise.resolve(Object.assign(
      { ok: false, expired: true, needLogin: true },
      res && typeof res === 'object' ? res : { error: '세션이 만료되었습니다.' }
    ));
  }

  function getSession() {
    try {
      const raw = localStorage.getItem(AUTH_STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  function saveSession(sessionObj) {
    try {
      localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(sessionObj || {}));
    } catch (_) {}
    updateSessionBanner();
  }

  function clearSession() {
    try {
      localStorage.removeItem(AUTH_STORAGE_KEY);
    } catch (_) {}
    updateSessionBanner();
  }

  function requireSessionOrRedirect() {
    const s = getSession();
    if (!s || !s.token || !s.name) {
      forceRedirectToLogin();
      return null;
    }
    return s;
  }

  function requireSession() {
    const s = getSession();
    if (!s || !s.token) {
      forceRedirectToLogin();
      return null;
    }
    return s;
  }

  function isGasConfigured() {
    return Boolean(
      GAS_WEBAPP_URL &&
      GAS_WEBAPP_URL.startsWith('https://') &&
      !GAS_WEBAPP_URL.includes('YOUR_DEPLOYMENT_ID')
    );
  }

  function hidePageLoadingOverlay() {
    const overlay = document.getElementById('pageLoadingOverlay');
    if (overlay) overlay.classList.add('is-hidden');
  }

  function updateSessionBanner(customStatus) {
    const el = document.getElementById('sessionInfoText');
    if (!el) return;
    if (customStatus) lastSyncLabel = customStatus;
    const s = getSession();
    const who = (s && (s.name || s.userId))
      ? `${s.name || s.userId} (${s.role || s.mode || '스터디원'})`
      : '로컬/게스트 세션';
    el.textContent = `${who} · 동기화: ${lastSyncLabel}`;
    if (isFrogMode()) scheduleFrogScan(el);
  }

  function broadcastSync(kind = 'all') {
    const stamp = Date.now();
    try {
      localStorage.setItem(`${LOCAL_CACHE_PREFIX}__last_sync__`, JSON.stringify({ kind, stamp }));
    } catch (_) {}
    if (syncChannel) {
      try {
        syncChannel.postMessage({ kind, stamp });
      } catch (_) {}
    }
  }

  function readCache(key, fallback = null) {
    try {
      const raw = localStorage.getItem(`${LOCAL_CACHE_PREFIX}${key}`);
      return raw !== null ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function writeCache(key, value) {
    try {
      localStorage.setItem(`${LOCAL_CACHE_PREFIX}${key}`, JSON.stringify(value));
    } catch (_) {}
  }

  function getCurrentPageKey() {
    return (window.location.pathname || 'default').split('/').pop() || 'default';
  }

  function saveViewState(patch = {}) {
    try {
      const raw = localStorage.getItem(VIEW_STATE_STORAGE_KEY);
      const allStates = raw ? JSON.parse(raw) : {};
      const pageKey = getCurrentPageKey();
      const prev = (allStates && typeof allStates === 'object' && allStates[pageKey]) ? allStates[pageKey] : {};
      allStates[pageKey] = Object.assign({}, prev, patch, {
        updatedAt: Date.now()
      });
      localStorage.setItem(VIEW_STATE_STORAGE_KEY, JSON.stringify(allStates));
      return allStates[pageKey];
    } catch (_) {
      return null;
    }
  }

  function getSavedViewState() {
    try {
      const raw = localStorage.getItem(VIEW_STATE_STORAGE_KEY);
      if (!raw) return null;
      const allStates = JSON.parse(raw);
      const pageKey = getCurrentPageKey();
      if (allStates && typeof allStates === 'object' && allStates[pageKey]) {
        return allStates[pageKey];
      }
      return null;
    } catch (_) {
      return null;
    }
  }

  function saveCurrentScrollPosition() {
    if (isRedirectingToLogin) return;
    saveViewState({
      scrollX: Math.round(window.scrollX || window.pageXOffset || 0),
      scrollY: Math.round(window.scrollY || window.pageYOffset || 0)
    });
  }

  function restoreSavedScrollPosition(maxAttempts = 18) {
    if (isRedirectingToLogin || hasUserScrolled()) return;
    const state = getSavedViewState();
    if (!state) return;
    const targetX = Number(state.scrollX || 0);
    const targetY = Number(state.scrollY || 0);
    if (targetX <= 0 && targetY <= 0) return;

    cancelScrollRestore();

    let attempts = 0;
    let lastAppliedY = null;

    const tryScroll = () => {
      __scrollRestoreTimer = null;
      if (isRedirectingToLogin || hasUserScrolled()) {
        cancelScrollRestore();
        return;
      }

      const maxScrollableY = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      const beforeY = window.scrollY || window.pageYOffset || 0;

      if (attempts > 0 && lastAppliedY !== null) {
        const expectedBeforeY = Math.min(lastAppliedY, maxScrollableY);
        if (Math.abs(beforeY - expectedBeforeY) > 80) {
          cancelScrollRestore();
          return;
        }
      }

      attempts += 1;
      __lastProgrammaticScrollAt = Date.now();
      window.scrollTo({ left: targetX, top: targetY, behavior: 'auto' });

      const currentY = window.scrollY || window.pageYOffset || 0;
      lastAppliedY = Math.min(targetY, maxScrollableY);

      const reachedOrClamped =
        Math.abs(currentY - targetY) < 24 ||
        (maxScrollableY < targetY && Math.abs(currentY - maxScrollableY) < 24);
      if (reachedOrClamped || attempts >= maxAttempts) return;

      __scrollRestoreTimer = setTimeout(tryScroll, 120);
    };

    __scrollRestoreRaf = requestAnimationFrame(() => {
      __scrollRestoreRaf = null;
      if (isRedirectingToLogin || hasUserScrolled()) return;
      __scrollRestoreTimer = setTimeout(tryScroll, 80);
    });
  }

  window.addEventListener('scroll', () => {
    if (isRedirectingToLogin) return;
    if (Date.now() - __lastProgrammaticScrollAt < 220) return;
    if (__scrollSaveTimer) clearTimeout(__scrollSaveTimer);
    __scrollSaveTimer = setTimeout(() => {
      if (isRedirectingToLogin || Date.now() - __lastProgrammaticScrollAt < 220) return;
      saveCurrentScrollPosition();
    }, 120);
  }, { passive: true });

  window.addEventListener('beforeunload', () => {
    cancelScrollRestore();
    saveCurrentScrollPosition();
  });

  async function parseResponseJson(res) {
    const rawText = await res.text();
    if (!rawText) {
      return {
        ok: false,
        httpStatus: res.status,
        networkError: true,
        error: `빈 응답이 반환되었습니다. (HTTP ${res.status})`
      };
    }
    try {
      return JSON.parse(rawText);
    } catch (_) {
      return {
        ok: false,
        httpStatus: res.status,
        parseError: true,
        error: `서버 응답(JSON) 파싱에 실패했습니다. (HTTP ${res.status})`
      };
    }
  }

  function buildGetQueryString(merged) {
    const qs = new URLSearchParams();
    Object.keys(merged).forEach((k) => {
      const v = merged[k];
      if (v === undefined || v === null) return;
      if (typeof v === 'object') {
        const serialized = JSON.stringify(v);
        if (serialized.length > 800) {
          qs.append(`${k}Json`, serialized);
        } else {
          qs.append(k, serialized);
        }
      } else {
        qs.append(k, String(v));
      }
    });
    return qs.toString();
  }

  function requestGasJsonp(urlWithParams, timeoutMs = API_TIMEOUT_MS) {
    return new Promise((resolve) => {
      const cbName = `__imyongJsonpCb_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const script = document.createElement('script');
      let settled = false;

      const cleanup = () => {
        if (timer) clearTimeout(timer);
        try {
          delete window[cbName];
        } catch (_) {
          window[cbName] = undefined;
        }
        if (script && script.parentNode) {
          script.parentNode.removeChild(script);
        }
      };

      const finish = (result) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(result);
      };

      const timer = setTimeout(() => {
        finish({ ok: false, networkError: true, error: '서버 응답 시간이 초과되었습니다.' });
      }, timeoutMs);

      window[cbName] = (data) => {
        finish(data && typeof data === 'object' ? data : { ok: false, parseError: true, error: '잘못된 서버 응답 형식입니다.' });
      };

      script.onerror = () => {
        finish({
          ok: false,
          networkError: true,
          error: 'Apps Script 응답이 차단되었거나(ERR_BLOCKED_BY_ORB) 연결에 실패했습니다.'
        });
      };

      const hostTarget = document.head || document.body || document.documentElement;
      const sep = urlWithParams.includes('?') ? '&' : '?';
      script.src = `${urlWithParams}${sep}callback=${encodeURIComponent(cbName)}`;
      hostTarget.appendChild(script);
    });
  }

  function splitTextIntoChunks(str, chunkSize = TEXT_CHUNK_SIZE) {
    const s = String(str || '');
    if (!s) return [''];
    const chunks = [];
    for (let i = 0; i < s.length; i += chunkSize) {
      chunks.push(s.slice(i, i + chunkSize));
    }
    return chunks;
  }

  function findLongestStringField(merged) {
    const skipKeys = new Set(['action', 'token', 'callback', '__chunkBatchId', '__chunkIndex', '__chunkTotal', '__chunkField']);
    if (typeof merged.text === 'string' && merged.text.length > 0) {
      return 'text';
    }
    let bestKey = '';
    let bestLen = 0;
    Object.keys(merged).forEach((k) => {
      if (skipKeys.has(k)) return;
      const v = merged[k];
      if (typeof v === 'string' && v.length > bestLen) {
        bestKey = k;
        bestLen = v.length;
      }
    });
    return bestKey;
  }

  async function sendChunkedGetJsonp(merged, options = {}, chunkSize = TEXT_CHUNK_SIZE) {
    if (isRedirectingToLogin) {
      return new Promise(() => {});
    }

    const isAuthAction = merged.action === 'login' || merged.action === 'logout';
    const fieldToSplit = findLongestStringField(merged);
    if (!fieldToSplit || typeof merged[fieldToSplit] !== 'string' || merged[fieldToSplit].length <= 1) {
      const msg = `요청 길이가 GET 허용 한도를 초과했습니다. (${buildGetQueryString(merged).length}자)`;
      if (!options.silent) showNotice(msg, 'error');
      return { ok: false, error: msg };
    }

    const chunks = splitTextIntoChunks(merged[fieldToSplit], chunkSize);
    const batchId = `chk_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const baseMeta = Object.assign({}, merged);
    delete baseMeta[fieldToSplit];

    let lastRes = { ok: false, error: '청크 전송 실패' };
    for (let idx = 0; idx < chunks.length; idx++) {
      const chunkPayload = Object.assign({}, baseMeta, {
        __chunkBatchId: batchId,
        __chunkIndex: idx,
        __chunkTotal: chunks.length,
        __chunkField: fieldToSplit,
        [fieldToSplit]: chunks[idx]
      });
      const qs = buildGetQueryString(chunkPayload);
      if (qs.length > GET_SAFE_URL_LEN && chunkSize > 80) {
        return sendChunkedGetJsonp(merged, options, Math.max(80, Math.floor(chunkSize * 0.65)));
      }
      if (qs.length > GET_SAFE_URL_LEN) {
        const msg = `청크 요청 길이가 허용 한도를 초과했습니다. (${qs.length}자)`;
        if (!options.silent) showNotice(msg, 'error');
        return { ok: false, error: msg };
      }
      const fullUrl = `${GAS_WEBAPP_URL}?${qs}`;
      lastRes = await requestGasJsonp(fullUrl, API_TIMEOUT_MS);
      if (!lastRes || !lastRes.ok || lastRes.valid === false) {
        if (!isAuthAction && (
          (merged.action === 'verifySession' && !lastRes?.networkError && !lastRes?.parseError) ||
          isAuthExpiredResponse(lastRes)
        )) {
          return handleAuthExpiredAndAbort(lastRes);
        }
        const errText = (lastRes && lastRes.error) || `청크 전송 중 오류가 발생했습니다. (${idx + 1}/${chunks.length})`;
        if (!options.silent) showNotice(errText, 'error');
        return { ok: false, error: errText };
      }
    }
    return lastRes;
  }

  async function sendSingleGetJsonp(merged, options = {}) {
    if (isRedirectingToLogin) {
      return new Promise(() => {});
    }

    const isAuthAction = merged.action === 'login' || merged.action === 'logout';
    const queryString = buildGetQueryString(merged);
    const hasChunkMeta = Boolean(merged && merged.__chunkBatchId);
    const longField = !hasChunkMeta ? findLongestStringField(merged) : '';

    if (queryString.length <= GET_SAFE_URL_LEN) {
      const fullUrl = `${GAS_WEBAPP_URL}?${queryString}`;
      const jsonpRes = await requestGasJsonp(fullUrl, API_TIMEOUT_MS);
      if (jsonpRes && jsonpRes.ok && jsonpRes.valid !== false) {
        return jsonpRes;
      }
      if (!isAuthAction && (
        (merged.action === 'verifySession' && !jsonpRes?.networkError && !jsonpRes?.parseError) ||
        isAuthExpiredResponse(jsonpRes)
      )) {
        return handleAuthExpiredAndAbort(jsonpRes);
      }
      if (!hasChunkMeta && longField && String(merged[longField] || '').length > TEXT_CHUNK_SIZE) {
        return sendChunkedGetJsonp(merged, options, TEXT_CHUNK_SIZE);
      }
      if (!options.silent) {
        showNotice((jsonpRes && jsonpRes.error) || '요청 처리에 실패했습니다.', 'error');
      }
      return jsonpRes;
    }

    if (!hasChunkMeta && longField && String(merged[longField] || '').length > 1) {
      return sendChunkedGetJsonp(merged, options, TEXT_CHUNK_SIZE);
    }

    const msg = `요청 길이가 GET 허용 한도를 초과했습니다. (${queryString.length}자)`;
    if (!options.silent) showNotice(msg, 'error');
    return { ok: false, error: msg };
  }

  async function callGasApi(action, payload = {}, method = 'GET', options = {}) {
    if (!isGasConfigured()) {
      return { ok: false, error: 'common_3.js의 GAS_WEBAPP_URL에 배포된 Apps Script 웹앱 주소를 입력해 주세요.' };
    }

    const isAuthAction = action === 'login' || action === 'logout';
    if (!isAuthAction && isRedirectingToLogin) {
      return new Promise(() => {});
    }

    const s = getSession();
    const token = (payload && payload.token) || (s && s.token) || '';
    if (!isAuthAction && !token) {
      return handleAuthExpiredAndAbort({ error: '로그인 세션이 없습니다.' });
    }

    const merged = Object.assign(
      { action, token },
      payload || {}
    );

    if (method !== 'POST' || options.forceGet) {
      return sendSingleGetJsonp(merged, options);
    }

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timerId = controller
      ? setTimeout(() => controller.abort(), API_TIMEOUT_MS)
      : null;

    try {
      const res = await fetch(GAS_WEBAPP_URL, {
        method: 'POST',
        mode: 'cors',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(merged),
        redirect: 'follow',
        signal: controller ? controller.signal : undefined
      });
      if (!isAuthAction && res.status === 401) {
        return handleAuthExpiredAndAbort({ httpStatus: 401, error: '세션이 만료되었습니다.' });
      }
      const parsed = await parseResponseJson(res);
      if (parsed && parsed.ok && parsed.valid !== false) {
        return parsed;
      }
      if (!isAuthAction && (
        (action === 'verifySession' && !parsed?.networkError && !parsed?.parseError) ||
        isAuthExpiredResponse(parsed)
      )) {
        return handleAuthExpiredAndAbort(Object.assign({}, parsed, { httpStatus: res.status }));
      }
      if (!options.silent) {
        showNotice((parsed && parsed.error) || '요청 처리에 실패했습니다.', 'error');
      }
      return parsed;
    } catch (err) {
      if (isRedirectingToLogin) {
        return new Promise(() => {});
      }
      if (options.fallbackToGetOnError) {
        return sendSingleGetJsonp(merged, options);
      }
      const isAbort = err && err.name === 'AbortError';
      const errMsg = isAbort
        ? '서버 응답 시간이 초과되었습니다. 잠시 후 다시 시도해 주세요.'
        : 'Apps Script POST 요청이 차단되었거나 네트워크 오류가 발생했습니다.';
      if (!options.silent) {
        showNotice(errMsg, 'error');
      }
      return {
        ok: false,
        networkError: true,
        error: errMsg
      };
    } finally {
      if (timerId) clearTimeout(timerId);
    }
  }

  function normalizeCommentPayload(payload = {}) {
    const next = Object.assign({}, payload);
    const rawText = String(next.text || '').trim();
    if (!rawText) return next;

    const s = getSession() || {};
    const prefixMatch = rawText.match(/^(?:\[답변:([^\]]+)\]\s*|\[\[Q_ANS::([^\]]+)\]\]\s*)/);
    const detectedMember = prefixMatch ? String(prefixMatch[1] || prefixMatch[2] || '').trim() : '';
    const memberName = String(next.memberName || detectedMember || '').trim();

    if (memberName && !next.isAnonymous && !next.isSecret) {
      const bodyOnly = prefixMatch ? rawText.slice(prefixMatch[0].length).trim() : rawText;
      next.memberName = memberName;
      next.text = `[[Q_ANS::${memberName}]] ${bodyOnly}`.trim();
    } else if (!next.author && s.name) {
      next.author = s.name;
    }

    return next;
  }

  async function loginStudyUser(userId, password) {
    const cleanUserId = String(userId || '').trim();
    const cleanPassword = String(password || '');

    const res = await callGasApi('login', {
      userId: cleanUserId,
      password: cleanPassword.trim()
    }, 'GET', { silent: true });

    if (!res || !res.ok) {
      return { ok: false, error: (res && res.error) || '로그인에 실패했습니다.' };
    }

    const userInfo = res.user || {};
    const sessionObj = {
      token: res.token,
      mode: res.mode || userInfo.role || 'user',
      role: userInfo.role || res.mode || 'user',
      userId: userInfo.userId || cleanUserId,
      name: userInfo.name || cleanUserId,
      isBirthdayToday: Boolean(res.isBirthdayToday),
      canSave: res.canSave !== undefined ? Boolean(res.canSave) : true,
      mustChangePassword: Boolean(res.mustChangePassword || userInfo.mustChangePassword),
      isBirthdayPassword: Boolean(res.isBirthdayPassword || userInfo.isBirthdayPassword)
    };
    saveSession(sessionObj);
    return { ok: true, user: sessionObj };
  }

  async function verifySessionWithServer() {
    const s = getSession();
    if (!s || !s.token) {
      return handleAuthExpiredAndAbort({ error: '로그인 세션이 없습니다.' });
    }
    const res = await callGasApi('verifySession', { token: s.token }, 'GET', { silent: true });
    if (!res || !res.ok || res.valid === false || !res.user) {
      if (!res || (!res.networkError && !res.parseError)) {
        return handleAuthExpiredAndAbort(res);
      }
      return { ok: false, error: res && res.error };
    }
    const userInfo = res.user || {};
    const updated = Object.assign({}, s, {
      name: userInfo.name || s.name,
      role: userInfo.role || s.role,
      userId: userInfo.userId || s.userId,
      isBirthdayToday: Boolean(res.isBirthdayToday),
      mustChangePassword: Boolean(
        res.mustChangePassword !== undefined ? res.mustChangePassword : (userInfo.mustChangePassword || s.mustChangePassword)
      ),
      isBirthdayPassword: Boolean(
        res.isBirthdayPassword !== undefined ? res.isBirthdayPassword : (userInfo.isBirthdayPassword || s.isBirthdayPassword)
      )
    });
    saveSession(updated);
    return { ok: true, user: updated };
  }

  async function logout() {
    const s = getSession();
    if (s && s.token && isGasConfigured()) {
      try {
        await callGasApi('logout', { token: s.token }, 'GET', { silent: true });
      } catch (_) {}
    }
    clearSession();
    window.location.replace('index.html?logout=1');
  }

  async function changeMyPassword(currentPassword, newPassword) {
    return callGasApi('changeMyPassword', { currentPassword, newPassword }, 'GET');
  }

  async function loadUserDataKey(dataKey) {
    const cached = readCache(dataKey, null);
    try {
      const res = await callGasApi('loadUserData', { dataKey }, 'GET', { silent: true });
      if (res && res.ok && res.items && res.items[dataKey]) {
        const val = res.items[dataKey].data;
        writeCache(dataKey, val);
        return val;
      }
    } catch (_) {}
    return cached;
  }

  async function saveUserDataKey(dataKey, data) {
    writeCache(dataKey, data);
    const res = await callGasApi('saveUserData', { dataKey, data }, 'POST', {
      fallbackToGetOnError: true
    });
    if (res && res.ok) {
      broadcastSync(`userdata:${dataKey}`);
    }
    return res;
  }

  function getPostsCacheKey(category) {
    return `posts_${category || 'ALL'}`;
  }

  async function listPosts(category = 'ALL') {
    const cacheKey = getPostsCacheKey(category);
    const cachedPosts = readCache(cacheKey, null) || readCache('posts_ALL', []);
    const res = await callGasApi('listPosts', { category }, 'GET', { silent: true });
    if (res && res.ok) {
      const list = Array.isArray(res.posts) ? res.posts : (Array.isArray(res.items) ? res.items : []);
      writeCache(cacheKey, list);
      updateSessionBanner('방금 완료');
      return Object.assign({}, res, { posts: list });
    }
    return { ok: true, posts: Array.isArray(cachedPosts) ? cachedPosts : [], fromCache: true };
  }

  async function createPost(postPayload) {
    const s = getSession() || {};
    if (!s.token) {
      return handleAuthExpiredAndAbort({ error: '로그인 세션이 없습니다.' });
    }

    const nowStr = formatNow();
    const tempId = `local_post_${Date.now()}`;
    const localPost = Object.assign({
      id: tempId,
      postId: tempId,
      author: postPayload.isAnonymous ? '익명' : (s.name || '스터디원'),
      createdAt: nowStr,
      comments: [],
      files: postPayload.files || []
    }, postPayload);

    const allCached = readCache('posts_ALL', []);
    writeCache('posts_ALL', [localPost, ...(Array.isArray(allCached) ? allCached : [])]);
    if (postPayload.category) {
      const catKey = getPostsCacheKey(postPayload.category);
      const catCached = readCache(catKey, []);
      writeCache(catKey, [localPost, ...(Array.isArray(catCached) ? catCached : [])]);
    }

    const res = await callGasApi('createPost', postPayload, 'POST', {
      silent: true,
      fallbackToGetOnError: true
    });
    if (res && res.ok) {
      broadcastSync('posts');
      showNotice('피드에 등록되고 동기화되었습니다.', 'success');
    } else {
      showNotice((res && res.error) || '로컬에 먼저 저장되었습니다. 연결 상태를 확인해 주세요.', 'info');
    }
    return res && res.ok ? res : { ok: true, post: localPost, fromCache: true };
  }

  async function updatePost(postUpdatePayload) {
    const res = await callGasApi('updatePost', postUpdatePayload, 'POST', {
      fallbackToGetOnError: true
    });
    if (res && res.ok) {
      broadcastSync('posts');
    }
    return res;
  }

  async function updatePostFiles(fileUpdatePayload) {
    const res = await callGasApi('updatePostFiles', fileUpdatePayload, 'POST', {
      fallbackToGetOnError: true
    });
    if (res && res.ok) {
      broadcastSync('posts');
    }
    return res;
  }

  async function addComment(commentPayload) {
    const normalized = normalizeCommentPayload(commentPayload);
    const res = await callGasApi('addComment', normalized, 'POST', {
      fallbackToGetOnError: true
    });
    if (res && res.ok) {
      broadcastSync('posts');
    }
    return res;
  }

  async function updateComment(commentUpdatePayload) {
    const normalized = normalizeCommentPayload(commentUpdatePayload);
    const res = await callGasApi('updateComment', normalized, 'POST', {
      fallbackToGetOnError: true
    });
    if (res && res.ok) {
      broadcastSync('posts');
    }
    return res;
  }

  async function deletePost(postId) {
    const allCached = readCache('posts_ALL', []);
    if (Array.isArray(allCached)) {
      writeCache('posts_ALL', allCached.filter((p) => (p.id || p.postId) !== postId));
    }
    broadcastSync('posts');
    return callGasApi('deletePost', { postId }, 'GET');
  }

  async function listSchedules() {
    const cachedSchedules = readCache('schedules_ALL', []);
    const res = await callGasApi('listSchedules', {}, 'GET', { silent: true });
    if (res && res.ok) {
      const list = Array.isArray(res.schedules) ? res.schedules : (Array.isArray(res.items) ? res.items : []);
      writeCache('schedules_ALL', list);
      return Object.assign({}, res, { schedules: list });
    }
    return { ok: true, schedules: Array.isArray(cachedSchedules) ? cachedSchedules : [], fromCache: true };
  }

  async function saveSchedule(schedulePayload) {
    const s = getSession() || {};
    if (!s.token) {
      return handleAuthExpiredAndAbort({ error: '로그인 세션이 없습니다.' });
    }

    const id = schedulePayload.id || `sch_${Date.now()}`;
    const item = Object.assign({}, schedulePayload, { id });
    const cached = readCache('schedules_ALL', []);
    const next = Array.isArray(cached) ? cached.filter((x) => x.id !== id) : [];
    next.push(item);
    writeCache('schedules_ALL', next);

    const res = await callGasApi('saveSchedule', item, 'POST', {
      silent: true,
      fallbackToGetOnError: true
    });
    if (res && res.ok) {
      broadcastSync('schedules');
    }
    return res && res.ok ? res : { ok: true, schedule: item, fromCache: true };
  }

  async function deleteSchedule(id) {
    const cached = readCache('schedules_ALL', []);
    if (Array.isArray(cached)) {
      writeCache('schedules_ALL', cached.filter((x) => x.id !== id));
    }
    broadcastSync('schedules');
    return callGasApi('deleteSchedule', { id }, 'GET');
  }

  async function linkQuestionsToSchedule(scheduleId, questionIds, targetDate = '', roundLabel = '', extra = {}) {
    const res = await callGasApi('linkQuestionsToSchedule', Object.assign({
      scheduleId,
      questionIds,
      targetDate,
      occurrenceDate: extra.occurrenceDate || targetDate,
      linkScope: extra.linkScope || 'occurrence',
      linkedQuestionsByDate: extra.linkedQuestionsByDate,
      roundLabel
    }, extra), 'POST', { fallbackToGetOnError: true });
    if (res && res.ok) {
      broadcastSync('all');
    }
    return res;
  }

  async function unlinkQuestionFromSchedule(scheduleId, questionId, targetDate = '') {
    const res = await callGasApi('unlinkQuestionFromSchedule', {
      scheduleId,
      questionId,
      targetDate,
      occurrenceDate: targetDate
    }, 'GET');
    if (res && res.ok) {
      broadcastSync('all');
    }
    return res;
  }

  async function syncNow() {
    if (typeof window.refreshAllData === 'function') {
      await window.refreshAllData(true);
    } else {
      await Promise.allSettled([
        listPosts('ALL'),
        listSchedules()
      ]);
      hidePageLoadingOverlay();
    }
    if (!hasUserScrolled()) {
      restoreSavedScrollPosition();
    }
    broadcastSync('all');
    showNotice('동기화가 완료되었습니다.', 'success');
  }

  function fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result || '');
        const commaIdx = result.indexOf(',');
        resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
      };
      reader.onerror = () => reject(new Error('파일을 읽지 못했습니다.'));
      reader.readAsDataURL(file);
    });
  }

  async function uploadFileToMyboxStudy(file, meta = {}) {
    if (!isGasConfigured()) {
      throw new Error('GAS 웹 앱 URL이 설정되지 않았습니다.');
    }

    const s = getSession();
    if (!s || !s.token) {
      return handleAuthExpiredAndAbort({ error: '로그인 세션이 없습니다.' });
    }

    const folderPath = meta.folderPath || MYBOX_FOLDER_PATH;
    showLoadingNotice(`${folderPath} 폴더로 "${file.name}" 업로드 중...`);

    try {
      const base64Data = await fileToBase64(file);

      const res = await callGasApi('proxyMyboxUpload', {
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        base64Data: base64Data,
        folderPath: folderPath,
        parentId: meta.parentId || '',
        isOverwrite: true,
        isAnonymous: Boolean(meta.isAnonymous),
        category: meta.category || '스터디',
        slot: meta.slot || ''
      }, 'POST', { silent: true });

      if (!res || !res.ok || !res.resourceId) {
        throw new Error((res && res.error) || '네이버 마이박스 파일 업로드에 실패했습니다.');
      }

      const resourceId = String(res.resourceId || res.fileId || res.id).trim();
      const fileRecord = Object.assign({
        id: resourceId,
        resourceId: resourceId,
        fileId: resourceId,
        name: file.name,
        size: Number(file.size || 0),
        mimeType: file.type || 'application/octet-stream',
        folderPath: folderPath,
        path: res.path || `${folderPath.replace(/\/$/, '')}/${file.name}`,
        storage: 'naver_mybox',
        uploadedBy: (s && s.name) || meta.author || '스터디원',
        uploadedById: (s && s.userId) || '',
        authorId: (s && s.userId) || '',
        isAnonymous: Boolean(meta.isAnonymous),
        category: meta.category || '스터디',
        slot: meta.slot || '',
        createdAt: formatNow()
      }, res, {
        id: resourceId,
        resourceId: resourceId,
        fileId: resourceId
      });

      try {
        localStorage.removeItem(`${LOCAL_CACHE_PREFIX}${MYBOX_INDEX_DATA_KEY}`);
      } catch (_) {}

      hideLoadingNotice();
      showNotice(`"${file.name}" 업로드 완료 (${folderPath})`, 'success');
      return fileRecord;
    } catch (err) {
      if (isRedirectingToLogin) {
        return new Promise(() => {});
      }
      hideLoadingNotice();
      showNotice(`업로드 실패: ${err && err.message ? err.message : String(err)}`, 'error');
      throw err;
    }
  }

  async function getMyboxDownloadUrl(fileObj) {
    const fileId = String(
      (fileObj && (fileObj.resourceId || fileObj.fileId || fileObj.id)) || ''
    ).trim();
    if (!fileId || !isGasConfigured()) return '';

    const res = await callGasApi('proxyMyboxDownloadUrl', {
      fileId: fileId,
      resourceId: fileId,
      fileName: (fileObj && fileObj.name) || '',
      path: (fileObj && fileObj.path) || ''
    }, 'GET');

    if (res && res.ok && res.downloadUrl) {
      return String(res.downloadUrl).trim();
    }
    return '';
  }

  async function getMyboxFileBlob(fileObj) {
    const fileId = String(
      (fileObj && (fileObj.resourceId || fileObj.fileId || fileObj.id)) || ''
    ).trim();
    if (!fileId || !isGasConfigured()) return null;

    const res = await callGasApi('proxyMyboxFileContent', {
      fileId: fileId,
      resourceId: fileId,
      fileName: (fileObj && fileObj.name) || '',
      path: (fileObj && fileObj.path) || ''
    }, 'GET');

    if (!res || !res.ok || !res.base64Data) return null;
    const cleanBase64 = String(res.base64Data).replace(/^data:[^;]+;base64,/, '').trim();
    if (!cleanBase64) return null;

    const bin = atob(cleanBase64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return {
      blob: new Blob([bytes], { type: res.mimeType || 'application/octet-stream' }),
      downloadUrl: res.downloadUrl || ''
    };
  }

  async function renameMyboxResource(fileObj, newName) {
    const resourceId = String(
      (fileObj && (fileObj.resourceId || fileObj.fileId || fileObj.id)) || ''
    ).trim();
    const cleanName = String(newName || '').trim();
    if (!resourceId || !cleanName || !isGasConfigured()) {
      return { ok: false, error: '대상 파일 ID와 새 이름이 필요합니다.' };
    }

    const res = await callGasApi('proxyMyboxRename', {
      resourceId: resourceId,
      name: cleanName
    }, 'GET');

    if (!res || !res.ok) {
      return { ok: false, error: (res && res.error) || '이름 변경 실패' };
    }

    try {
      localStorage.removeItem(`${LOCAL_CACHE_PREFIX}${MYBOX_INDEX_DATA_KEY}`);
    } catch (_) {}

    return { ok: true, name: cleanName };
  }

  async function deleteMyboxResource(fileObj) {
    const resourceId = String(
      (fileObj && (fileObj.resourceId || fileObj.fileId || fileObj.id)) || ''
    ).trim();
    if (!resourceId || !isGasConfigured()) {
      return { ok: false, error: '대상 파일 ID가 필요합니다.' };
    }

    const res = await callGasApi('proxyMyboxDelete', {
      resourceId: resourceId
    }, 'GET');

    if (!res || !res.ok) {
      return { ok: false, error: (res && res.error) || '삭제 실패' };
    }

    try {
      localStorage.removeItem(`${LOCAL_CACHE_PREFIX}${MYBOX_INDEX_DATA_KEY}`);
    } catch (_) {}

    return { ok: true };
  }

  async function getSavedMyboxFileIndex() {
    const cached = readCache(MYBOX_INDEX_DATA_KEY, []);
    const res = await callGasApi('listMyboxFiles', {}, 'GET', { silent: true });
    if (res && res.ok && Array.isArray(res.files)) {
      writeCache(MYBOX_INDEX_DATA_KEY, res.files);
      return res.files;
    }
    return Array.isArray(cached) ? cached : [];
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toDateYmd(dt) {
    const d = dt instanceof Date ? dt : new Date(dt);
    if (Number.isNaN(d.getTime())) {
      const now = new Date();
      return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    }
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function formatNow() {
    const d = new Date();
    const ymd = toDateYmd(d);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${ymd} ${hh}:${mm}`;
  }

  function ensureToastHost() {
    let host = document.getElementById('libToastHost');
    if (!host) {
      host = document.createElement('div');
      host.id = 'libToastHost';
      host.className = 'lib-toast-host';
      document.body.appendChild(host);
    }
    return host;
  }

  function showLoadingNotice(message = '업로드 중입니다...') {
    const host = ensureToastHost();
    if (activeLoadingToast) {
      activeLoadingToast.textContent = isFrogMode() ? transformFrogText(message) : message;
      return activeLoadingToast;
    }
    const el = document.createElement('div');
    el.id = 'libUploadLoadingToast';
    el.className = 'lib-toast loading';
    el.textContent = isFrogMode() ? transformFrogText(message) : message;
    host.appendChild(el);
    activeLoadingToast = el;
    return el;
  }

  function hideLoadingNotice() {
    if (activeLoadingToast) {
      activeLoadingToast.remove();
      activeLoadingToast = null;
    }
    const legacy = document.getElementById('libUploadLoadingToast');
    if (legacy) legacy.remove();
  }

  function showNotice(message, type = 'info', duration = 2600) {
    const host = ensureToastHost();
    const toast = document.createElement('div');
    toast.className = `lib-toast ${type}`;
    toast.textContent = isFrogMode() ? transformFrogText(message) : message;
    host.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transition = 'opacity 0.2s ease';
      setTimeout(() => toast.remove(), 220);
    }, duration);
  }

  function handleExternalSyncEvent() {
    if (typeof window.runBackgroundRefresh === 'function') {
      window.runBackgroundRefresh(true);
    } else if (typeof window.refreshAllData === 'function') {
      window.refreshAllData(false, {
        skipCacheApply: true,
        skipSavedView: true,
        silentBackground: true
      });
    }
  }

  if (syncChannel) {
    syncChannel.onmessage = handleExternalSyncEvent;
  }

  window.addEventListener('storage', (e) => {
    if (e.key === `${LOCAL_CACHE_PREFIX}__last_sync__`) {
      handleExternalSyncEvent();
    } else if (e.key === THEME_STORAGE_KEY) {
      applyThemeMode(isDarkMode());
    } else if (e.key === FROG_STORAGE_KEY) {
      setFrogMode(isFrogMode());
    }
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      updateSessionBanner();
      ensureGlobalDisplayControls();
    }, { once: true });
  } else {
    updateSessionBanner();
    ensureGlobalDisplayControls();
  }

  const apiObj = {
    getSession,
    saveSession,
    clearSession,
    requireSessionOrRedirect,
    requireSession,
    forceRedirectToLogin,
    isAuthExpiredResponse,
    isRedirecting: () => isRedirectingToLogin,
    isGasConfigured,
    callGasApi,
    loginStudyUser,
    verifySessionWithServer,
    logout,
    changeMyPassword,
    loadUserDataKey,
    saveUserDataKey,
    saveViewState,
    getSavedViewState,
    saveCurrentScrollPosition,
    restoreSavedScrollPosition,
    cancelScrollRestore,
    listPosts,
    createPost,
    updatePost,
    updatePostFiles,
    addComment,
    updateComment,
    deletePost,
    listSchedules,
    saveSchedule,
    deleteSchedule,
    linkQuestionsToSchedule,
    unlinkQuestionFromSchedule,
    syncNow,
    uploadFileToMyboxStudy,
    getMyboxDownloadUrl,
    getMyboxFileBlob,
    renameMyboxResource,
    deleteMyboxResource,
    getSavedMyboxFileIndex,
    escapeHtml,
    toDateYmd,
    formatNow,
    showLoadingNotice,
    hideLoadingNotice,
    hidePageLoadingOverlay,
    updateSessionBanner,
    showNotice,
    isDarkMode,
    isFrogMode,
    applyThemeMode,
    setFrogMode,
    transformFrogText,
    ensureGlobalDisplayControls
  };

  window.ImyongHub = apiObj;
})();
