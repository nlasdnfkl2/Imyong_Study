(function () {
  const GAS_WEBAPP_URL = 'https://script.google.com/macros/s/AKfycbzh-dqt3fzkoToOOHANsu32g53psxnWVtXubTgXyinoHW6jt_uWu1p5CE_QCiQ8iqhf/exec';

  const AUTH_STORAGE_KEY = 'libteacher_study_session_v2';
  const MYBOX_INDEX_DATA_KEY = 'mybox_files_index';
  const LOCAL_CACHE_PREFIX = 'libteacher_cache_v2_';
  const VIEW_STATE_STORAGE_KEY = 'libteacher_study_view_state_v2';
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
      return { ok: false, error: 'common_2.js의 GAS_WEBAPP_URL에 배포된 Apps Script 웹앱 주소를 입력해 주세요.' };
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
      host.style.position = 'fixed';
      host.style.right = '14px';
      host.style.bottom = '54px';
      host.style.zIndex = '9999';
      host.style.display = 'flex';
      host.style.flexDirection = 'column';
      host.style.gap = '8px';
      host.style.pointerEvents = 'none';
      document.body.appendChild(host);
    }
    return host;
  }

  function showLoadingNotice(message = '업로드 중입니다...') {
    const host = ensureToastHost();
    if (activeLoadingToast) {
      activeLoadingToast.textContent = message;
      return activeLoadingToast;
    }
    const el = document.createElement('div');
    el.id = 'libUploadLoadingToast';
    el.className = 'lib-toast loading';
    el.textContent = message;
    el.style.padding = '10px 14px';
    el.style.borderRadius = '8px';
    el.style.background = '#18181b';
    el.style.color = '#ffffff';
    el.style.fontSize = '13px';
    el.style.boxShadow = '0 6px 20px rgba(0,0,0,0.22)';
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
    toast.textContent = message;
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
    }
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => updateSessionBanner(), { once: true });
  } else {
    updateSessionBanner();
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
    showNotice
  };

  window.ImyongHub = apiObj;
})();
```[cite: 8]

---

### 2. `study-app-core_2.js` 전체 수정본

```javascript
/* ==========================================================================
   study-app-core.js
- 전역 상태 관리, 세션 검증, GAS API 통신, 날짜/회차 유틸
- 공용 중첩 안전 로딩 오버레이 (window.__screenLoadingCount / withScreenLoading)
- 스터디 일정(단일·반복) 전역 날짜·시간순 회차 자동 계산 (이전 일정 추가/삭제 시 자동 갱신)
- 피드 게시물 회차 중복 등록 방지
- 스터디 캘린더 렌더링, 일정 저장/삭제, 날짜별(occurrenceDate) 인라인 스터디 1 : 질문 N 연결 관리
- 질문 상태 분류 (답할 질문 / 예정된 질문 / 지난 질문)
- 답변 입력 textarea 자동 확장 (마지막 줄 + 여백 1줄 + 여유분, 스크롤 점프 차단)
- 개인 메모 수정 기능 & 우측 메모 동행 미니 타이머
- 세로로 긴 화면에서 스크롤 시 상단 기능 바 클래스 전환 (리플로우 없음)
- 초기 로딩 가속(캐시 선반영, 세션 검증 병렬화, 통합 부트스트랩 + 폴백)
- 자동 백그라운드 새로고침 & 우하단 상태 토스트 (변경점 없을 때 재렌더링 생략)
   ========================================================================== */

const STUDY_MEMBERS = ['양승민', '박은정', '이인혜', '문태양'];
const MEMBER_SLOTS = ['양승민', '박은정', '이인혜', '문태양', '공통'];
const WEEKDAY_LABELS = ['일', '월', '화', '수', '목', '금', '토'];

const AppState = {
  session: null,
  posts: [],
  schedules: [],
  selectedDate: '',
  calYear: 2026,
  calMonth: 11,
  editingScheduleId: null,
  linkingSchedule: null,
  editingPostId: null,
  editingMemoState: {
    kind: null,
    idOrIndex: null
  },
  activeView: 'feed',
  feedCategory: 'ALL',
  feedOnlyCategory: 'ALL',
  feedbackTab: 'received',
  unansweredMode: 'mine',
  memos: [],
  tempMemos: [],
  stagedPostFiles: [],
  memberSplitFiles: {
    '양승민': [],
    '박은정': [],
    '이인혜': [],
    '문태양': [],
    '공통': []
  },
  commentStagedFiles: {},
  qAnswerStagedFiles: {},
  questionAnswerStagedFiles: {},
  modalState: {
    postId: '',
    memberName: '문태양',
    fontSize: 'lg',
    sideTab: 'all',
    questionCollapsed: false
  },
  ocrState: {
    target: 'post',
    targetPostId: '',
    targetMember: '',
    imageSrc: '',
    lastText: '',
    running: false
  },
  recState: {
    targetType: 'post',
    targetPostId: '',
    targetMember: '',
    mediaRecorder: null,
    audioStream: null,
    audioCtx: null,
    analyser: null,
    rafId: null,
    timerId: null,
    chunks: [],
    elapsedSec: 0,
    paused: false,
    recordedBlob: null,
    recordedMime: 'audio/webm'
  },
  clockState: {
    mode: 'timer',
    running: false,
    remainingSec: 150,
    elapsedSec: 0,
    lastTickMs: 0,
    intervalId: null,
    laps: []
  }
};

window.AppState = AppState;

/* ==========================================================================
   공용 중첩 안전 블러 로딩 오버레이
   ========================================================================== */

if (typeof window.__screenLoadingCount !== 'number') {
  window.__screenLoadingCount = 0;
}

function ensureSharedLoadingOverlayDom() {
  if (!document.getElementById('qSavingOverlayStyle')) {
    const style = document.createElement('style');
    style.id = 'qSavingOverlayStyle';
    style.textContent = `
      #qSaveLoadingOverlay {
        position: fixed;
        inset: 0;
        z-index: 99999;
        display: none;
        align-items: center;
        justify-content: center;
        background: rgba(255, 255, 255, 0.42);
        backdrop-filter: blur(4px);
        -webkit-backdrop-filter: blur(4px);
        cursor: wait;
      }
      #qSaveLoadingOverlay.is-active {
        display: flex;
      }
      .q-save-spinner-box {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 12px;
        padding: 20px 28px;
        background: #fff;
        border: 2.5px solid #111;
        box-shadow: 5px 5px 0 #111;
        border-radius: 10px;
        color: #111;
        font-weight: 800;
        font-size: 0.92rem;
      }
      .q-save-spinner {
        width: 34px;
        height: 34px;
        border: 4px solid rgba(17, 17, 17, 0.16);
        border-top-color: #111;
        border-radius: 50%;
        animation: qSpin 0.75s linear infinite;
      }
      @keyframes qSpin {
        to { transform: rotate(360deg); }
      }
    `;
    document.head.appendChild(style);
  }
  let overlay = document.getElementById('qSaveLoadingOverlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'qSaveLoadingOverlay';
    overlay.setAttribute('role', 'status');
    overlay.setAttribute('aria-live', 'polite');
    overlay.innerHTML = `
      <div class="q-save-spinner-box">
        <div class="q-save-spinner"></div>
        <span id="qSaveLoadingText">처리 중...</span>
      </div>
    `;
    document.body.appendChild(overlay);
  }
  return overlay;
}

if (typeof window.updateScreenLoadingText !== 'function') {
  window.updateScreenLoadingText = function updateScreenLoadingText(labelText = '처리 중...') {
    ensureSharedLoadingOverlayDom();
    const textEl = document.getElementById('qSaveLoadingText');
    if (textEl) textEl.textContent = String(labelText || '처리 중...');
  };
}

if (typeof window.setSaveScreenBlurLoading !== 'function') {
  window.setSaveScreenBlurLoading = function setSaveScreenBlurLoading(isLoading, labelText = '처리 중...', force = false) {
    const overlay = ensureSharedLoadingOverlayDom();
    const curCount = Number(window.__screenLoadingCount || 0);
    if (isLoading) {
      window.__screenLoadingCount = curCount + 1;
      const textEl = document.getElementById('qSaveLoadingText');
      if (textEl) textEl.textContent = String(labelText || '처리 중...');
      overlay.classList.add('is-active');
    } else {
      const nextCount = force ? 0 : Math.max(0, curCount - 1);
      window.__screenLoadingCount = nextCount;
      if (nextCount === 0) {
        overlay.classList.remove('is-active');
      }
    }
  };
}

if (typeof window.withScreenLoading !== 'function') {
  window.withScreenLoading = async function withScreenLoading(labelText, asyncFn) {
    window.setSaveScreenBlurLoading(true, labelText);
    try {
      return await asyncFn();
    } finally {
      window.setSaveScreenBlurLoading(false);
    }
  };
}

let loadingOverlayRefCount = 0;
let isRedirectingToLogin = false;

const AUTH_EXPIRED_CODE_RE = /^(UNAUTHORIZED|UNAUTHENTICATED|SESSION_EXPIRED|INVALID_SESSION|EXPIRED_SESSION|TOKEN_EXPIRED|INVALID_TOKEN|EXPIRED_TOKEN|INVALID_AUTH|TOKEN_REQUIRED|SESSION_REQUIRED|NEED_LOGIN|AUTH_REQUIRED)$/i;
const AUTH_EXPIRED_MSG_RE = /(세션.{0,12}(만료|종료|없|유효|오류|불일치)|토큰.{0,12}(만료|종료|없|유효|오류|불일치)|(유효하지\s*않은|만료된|잘못된)\s*(세션|토큰|인증)|인증.{0,8}(만료|필요)|로그인.{0,6}만료|로그인.{0,3}필요|다시\s*로그인|session\s*(expired|invalid|missing|not\s*found)|token\s*(expired|invalid|missing|not\s*found)|unauthorized|unauthenticated)/i;

function isAnyRedirectingToLogin() {
  return isRedirectingToLogin || Boolean(window.ImyongHub?.isRedirecting?.());
}

function isLoginPage() {
  const page = (window.location.pathname || '').split('/').pop() || 'index.html';
  return page === 'index.html' || page === '';
}

function isAuthExpiredResponse(target) {
  if (typeof window.ImyongHub?.isAuthExpiredResponse === 'function') {
    return window.ImyongHub.isAuthExpiredResponse(target);
  }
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

function forceRedirectToLogin() {
  if (isAnyRedirectingToLogin()) return;

  AppState.session = null;
  const hub = window.ImyongHub;
  if (typeof hub?.forceRedirectToLogin === 'function') {
    hub.forceRedirectToLogin();
    if (hub.isRedirecting?.() || !isLoginPage()) {
      isRedirectingToLogin = true;
    }
    return;
  }

  try {
    if (typeof hub?.clearSession === 'function') {
      hub.clearSession();
    } else if (typeof hub?.removeSession === 'function') {
      hub.removeSession();
    } else {
      localStorage.removeItem('libteacher_study_session_v2');
    }
  } catch (_) {}

  if (isLoginPage()) {
    return;
  }
  isRedirectingToLogin = true;
  window.location.replace('index.html?needLogin=1');
}

window.forceRedirectToLogin = forceRedirectToLogin;

function readJsonStorage(key, fallback = null) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (_) {
    return fallback;
  }
}

function writeJsonStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (_) {}
}

function getGasEndpoint() {
  const hub = window.ImyongHub;
  if (hub && hub.apiUrl) return String(hub.apiUrl).trim();
  if (window.GAS_WEB_APP_URL) return String(window.GAS_WEB_APP_URL).trim();
  return '';
}

function getTodayKstDateStr() {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Seoul',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).formatToParts(new Date());
    const y = parts.find(p => p.type === 'year')?.value || '2026';
    const m = parts.find(p => p.type === 'month')?.value || '01';
    const d = parts.find(p => p.type === 'day')?.value || '01';
    return `${y}-${m}-${d}`;
  } catch (_) {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }
}

function normalizeIso10(val) {
  const s = String(val || '').trim();
  const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : '';
}

function parseIsoDateLocal(dateStr) {
  const m = String(dateStr || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(y, mo - 1, d, 12, 0, 0);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) {
    return null;
  }
  return dt;
}

function formatDateIso(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysIso(dateStr, deltaDays) {
  const dt = parseIsoDateLocal(dateStr);
  if (!dt) return '';
  dt.setDate(dt.getDate() + Number(deltaDays || 0));
  return formatDateIso(dt);
}

function compareIsoDate(a, b) {
  const sa = String(a || '').slice(0, 10);
  const sb = String(b || '').slice(0, 10);
  if (!sa && !sb) return 0;
  if (!sa) return 1;
  if (!sb) return -1;
  return sa.localeCompare(sb);
}

function normalizeTimeSortKey(timeStr) {
  const s = String(timeStr || '').trim();
  const m = s.match(/^(\d{1,2}):(\d{2})/);
  if (!m) return '99:99';
  const hh = String(Math.min(23, Math.max(0, Number(m[1])))).padStart(2, '0');
  const mm = String(Math.min(59, Math.max(0, Number(m[2])))).padStart(2, '0');
  return `${hh}:${mm}`;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatFileSize(bytes) {
  const n = Number(bytes || 0);
  if (!n || n <= 0) return '0B';
  if (n < 1024) return `${n}B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)}KB`;
  return `${(n / (1024 * 1024)).toFixed(1)}MB`;
}

function setLoadingOverlay(show, labelText) {
  const overlay = document.getElementById('pageLoadingOverlay');
  const textEl = document.getElementById('pageLoadingText');
  if (!overlay) return;

  if (show) {
    loadingOverlayRefCount += 1;
    if (textEl && labelText && loadingOverlayRefCount === 1) {
      textEl.textContent = labelText;
    }
    overlay.classList.remove('is-hidden');
  } else {
    loadingOverlayRefCount = Math.max(0, loadingOverlayRefCount - 1);
    if (loadingOverlayRefCount === 0) {
      overlay.classList.add('is-hidden');
    }
  }
}

window.setLoadingOverlay = setLoadingOverlay;

/* ==========================================================================
   질문 답변 첨부 파일 병합 헬퍼
   ========================================================================== */

function findMemberAnswerCommentForMerge(postId, memberName) {
  const post = (AppState.posts || []).find(p => String(p.id) === String(postId));
  if (!post || !Array.isArray(post.comments)) return null;
  const targetMember = String(memberName || '').trim();
  for (let i = post.comments.length - 1; i >= 0; i--) {
    const c = post.comments[i];
    if (!c) continue;
    const cMember = String(c.memberName || '').trim();
    const rawText = String(c.text || '').trim();
    const m = rawText.match(/^(?:\[답변:([^\]]+)\]\s*|\[\[Q_ANS::([^\]]+)\]\]\s*)/);
    const parsedMember = m ? String(m[1] || m[2] || '').trim() : '';
    if ((targetMember && cMember === targetMember) || (targetMember && parsed
