(function () {
  const GAS_WEBAPP_URL = 'https://script.google.com/macros/s/AKfycbzh-dqt3fzkoToOOHANsu32g53psxnWVtXubTgXyinoHW6jt_uWu1p5CE_QCiQ8iqhf/exec';

  const AUTH_STORAGE_KEY = 'libteacher_study_session_v2';
  const MYBOX_INDEX_DATA_KEY = 'mybox_files_index';
  const LOCAL_CACHE_PREFIX = 'libteacher_cache_v2_';
  const MYBOX_FOLDER_PATH = '/study';
  const SYNC_CHANNEL_NAME = 'libteacher_study_sync_v2';
  const API_TIMEOUT_MS = 12000;

  const syncChannel = typeof BroadcastChannel !== 'undefined'
    ? new BroadcastChannel(SYNC_CHANNEL_NAME)
    : null;

  let activeLoadingToast = null;
  let lastSyncLabel = '대기 중';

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
      window.location.href = 'index.html';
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
    const who = (s && (s.name || s.userId)) ? `${s.name} (${s.role || '스터디원'})` : '로컬/게스트 세션';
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

  async function parseResponseJson(res) {
    const rawText = await res.text();
    if (!rawText) {
      return { ok: false, error: `빈 응답이 반환되었습니다. (HTTP ${res.status})` };
    }
    try {
      return JSON.parse(rawText);
    } catch (_) {
      return {
        ok: false,
        error: `서버 응답(JSON) 파싱에 실패했습니다. (HTTP ${res.status})`
      };
    }
  }

  async function callGasApi(action, payload = {}, method = 'POST') {
    if (!isGasConfigured()) {
      return { ok: false, error: 'common.js의 GAS_WEBAPP_URL에 배포된 Apps Script 웹앱 주소를 입력해 주세요.' };
    }

    const s = getSession();
    const merged = Object.assign(
      { action, token: (s && s.token) || '' },
      payload || {}
    );

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timerId = controller
      ? setTimeout(() => controller.abort(), API_TIMEOUT_MS)
      : null;

    try {
      if (method === 'GET') {
        const qs = new URLSearchParams();
        Object.keys(merged).forEach((k) => {
          if (merged[k] !== undefined && merged[k] !== null) {
            qs.append(k, typeof merged[k] === 'object' ? JSON.stringify(merged[k]) : String(merged[k]));
          }
        });
        const res = await fetch(`${GAS_WEBAPP_URL}?${qs.toString()}`, {
          method: 'GET',
          redirect: 'follow',
          signal: controller ? controller.signal : undefined
        });
        return await parseResponseJson(res);
      }

      const res = await fetch(GAS_WEBAPP_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(merged),
        redirect: 'follow',
        signal: controller ? controller.signal : undefined
      });
      return await parseResponseJson(res);
    } catch (err) {
      const isAbort = err && err.name === 'AbortError';
      return {
        ok: false,
        error: isAbort
          ? '서버 응답 시간이 초과되었습니다. 로컬 캐시 상태로 전환합니다.'
          : `네트워크 요청 실패: ${err && err.message ? err.message : String(err)}`
      };
    } finally {
      if (timerId) clearTimeout(timerId);
    }
  }

  /* ==================== 1. 인증 · 계정 API ==================== */
  async function loginStudyUser(userId, password) {
    const cleanUserId = String(userId || '').trim();
    const cleanPassword = String(password || '');

    const res = await callGasApi('login', {
      userId: cleanUserId,
      password: cleanPassword.trim()
    }, 'POST');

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
    if (!s || !s.token) return { ok: false };
    const res = await callGasApi('verifySession', { token: s.token }, 'POST');
    if (!res || !res.ok) {
      clearSession();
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
        await callGasApi('logout', { token: s.token }, 'POST');
      } catch (_) {}
    }
    clearSession();
    window.location.href = 'index.html';
  }

  async function changeMyPassword(currentPassword, newPassword) {
    return callGasApi('changeMyPassword', { currentPassword, newPassword }, 'POST');
  }

  /* ==================== 2. 개인 데이터(user_data 시트 + 로컬 캐시) ==================== */
  async function loadUserDataKey(dataKey) {
    const cached = readCache(dataKey, null);
    try {
      const res = await callGasApi('loadUserData', { dataKey }, 'POST');
      if (res && res.ok && res.items && res.items[dataKey]) {
        const val = res.items[dataKey].data;
        writeCache(dataKey, val);
        updateSessionBanner(`서버 동기화 완료 (${formatNow()})`);
        return val;
      }
    } catch (_) {}

    if (cached !== null) {
      updateSessionBanner(`로컬 캐시 사용 (${formatNow()})`);
    }
    return cached;
  }

  async function saveUserDataKey(dataKey, data) {
    writeCache(dataKey, data);
    broadcastSync(`userdata:${dataKey}`);
    const res = await callGasApi('saveUserData', { dataKey, data }, 'POST');
    if (res && res.ok) {
      updateSessionBanner(`저장 및 동기화 완료 (${formatNow()})`);
    } else {
      updateSessionBanner(`로컬 저장됨 · 서버 대기 (${formatNow()})`);
    }
    return res;
  }

  /* ==================== 3. 피드 · 댓글 · 일정 API (캐시 폴백 포함) ==================== */
  function getPostsCacheKey(category) {
    return `posts_${category || 'ALL'}`;
  }

  async function listPosts(category = 'ALL') {
    const cacheKey = getPostsCacheKey(category);
    const cachedPosts = readCache(cacheKey, null) || readCache('posts_ALL', []);
    const res = await callGasApi('listPosts', { category }, 'POST');
    if (res && res.ok) {
      const list = Array.isArray(res.posts) ? res.posts : (Array.isArray(res.items) ? res.items : []);
      writeCache(cacheKey, list);
      updateSessionBanner(`피드 동기화 완료 (${formatNow()})`);
      return Object.assign({}, res, { posts: list });
    }
    updateSessionBanner(`로컬 피드 캐시 반영 (${formatNow()})`);
    return { ok: true, posts: Array.isArray(cachedPosts) ? cachedPosts : [], fromCache: true };
  }

  async function createPost(postPayload) {
    const nowStr = formatNow();
    const s = getSession() || {};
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
    broadcastSync('posts');

    const res = await callGasApi('createPost', postPayload, 'POST');
    if (res && res.ok) {
      updateSessionBanner(`게시물 동기화 완료 (${formatNow()})`);
      showNotice('피드에 등록되고 동기화되었습니다.', 'success');
    } else {
      updateSessionBanner(`로컬 저장됨 · 서버 재시도 필요 (${formatNow()})`);
      showNotice('로컬에 먼저 저장되었습니다. 연결 상태를 확인해 주세요.', 'info');
    }
    return res && res.ok ? res : { ok: true, post: localPost, fromCache: true };
  }

  async function updatePostFiles(fileUpdatePayload) {
    broadcastSync('posts');
    const res = await callGasApi('updatePostFiles', fileUpdatePayload, 'POST');
    if (res && res.ok) {
      updateSessionBanner(`첨부 파일 동기화 완료 (${formatNow()})`);
    }
    return res;
  }

  async function addComment(commentPayload) {
    broadcastSync('posts');
    const res = await callGasApi('addComment', commentPayload, 'POST');
    if (res && res.ok) {
      updateSessionBanner(`댓글 동기화 완료 (${formatNow()})`);
    }
    return res;
  }

  async function deletePost(postId) {
    const allCached = readCache('posts_ALL', []);
    if (Array.isArray(allCached)) {
      writeCache('posts_ALL', allCached.filter((p) => (p.id || p.postId) !== postId));
    }
    broadcastSync('posts');
    const res = await callGasApi('deletePost', { postId }, 'POST');
    if (res && res.ok) {
      updateSessionBanner(`삭제 동기화 완료 (${formatNow()})`);
    }
    return res;
  }

  async function listSchedules() {
    const cachedSchedules = readCache('schedules_ALL', []);
    const res = await callGasApi('listSchedules', {}, 'POST');
    if (res && res.ok) {
      const list = Array.isArray(res.schedules) ? res.schedules : (Array.isArray(res.items) ? res.items : []);
      writeCache('schedules_ALL', list);
      updateSessionBanner(`일정 동기화 완료 (${formatNow()})`);
      return Object.assign({}, res, { schedules: list });
    }
    return { ok: true, schedules: Array.isArray(cachedSchedules) ? cachedSchedules : [], fromCache: true };
  }

  async function saveSchedule(schedulePayload) {
    const id = schedulePayload.id || `sch_${Date.now()}`;
    const item = Object.assign({}, schedulePayload, { id });
    const cached = readCache('schedules_ALL', []);
    const next = Array.isArray(cached) ? cached.filter((x) => x.id !== id) : [];
    next.push(item);
    writeCache('schedules_ALL', next);
    broadcastSync('schedules');

    const res = await callGasApi('saveSchedule', item, 'POST');
    if (res && res.ok) {
      updateSessionBanner(`일정 동기화 완료 (${formatNow()})`);
    }
    return res && res.ok ? res : { ok: true, schedule: item, fromCache: true };
  }

  async function deleteSchedule(id) {
    const cached = readCache('schedules_ALL', []);
    if (Array.isArray(cached)) {
      writeCache('schedules_ALL', cached.filter((x) => x.id !== id));
    }
    broadcastSync('schedules');
    const res = await callGasApi('deleteSchedule', { id }, 'POST');
    if (res && res.ok) {
      updateSessionBanner(`일정 삭제 동기화 완료 (${formatNow()})`);
    }
    return res;
  }

  /* ==================== 수동 / 자동 전체 동기화 헬퍼 ==================== */
  async function syncNow() {
    showLoadingNotice('스터디 데이터를 동기화하는 중...');
    updateSessionBanner('동기화 진행 중...');
    try {
      if (typeof window.refreshAllData === 'function') {
        await window.refreshAllData(true);
      } else {
        await Promise.allSettled([
          listPosts('ALL'),
          listSchedules()
        ]);
      }
      broadcastSync('all');
      showNotice('동기화가 완료되었습니다.', 'success');
    } finally {
      hideLoadingNotice();
      hidePageLoadingOverlay();
    }
  }

  /* ==================== 4. 네이버 마이박스 API (GAS 프록시 연동) ==================== */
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
      }, 'POST');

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
    }, 'POST');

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
    }, 'POST');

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
    }, 'POST');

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
    }, 'POST');

    if (!res || !res.ok) {
      return { ok: false, error: (res && res.error) || '삭제 실패' };
    }

    try {
      localStorage.removeItem(`${LOCAL_CACHE_PREFIX}${MYBOX_INDEX_DATA_KEY}`);
    } catch (_) {}

    return { ok: true };
  }

  async function getSavedMyboxFileIndex() {
    const list = await loadUserDataKey(MYBOX_INDEX_DATA_KEY);
    return Array.isArray(list) ? list : [];
  }

  /* ==================== 공통 유틸 ==================== */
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
      host.style.right = '20px';
      host.style.bottom = '20px';
      host.style.zIndex = '9999';
      host.style.display = 'flex';
      host.style.flexDirection = 'column';
      host.style.gap = '8px';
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

  // 다른 탭/창 변경 수신 -> 화면 갱신 트리거
  function handleExternalSyncEvent() {
    updateSessionBanner(`다른 탭 변경 반영 (${formatNow()})`);
    if (typeof window.refreshAllData === 'function') {
      window.refreshAllData(true);
    }
  }

  if (syncChannel) {
    syncChannel.onmessage = handleExternalSyncEvent;
  }

  window.addEventListener('storage', (e) => {
    if (e.key === `${LOCAL_CACHE_PREFIX}__last_sync__` || (e.key && e.key.startsWith(LOCAL_CACHE_PREFIX))) {
      handleExternalSyncEvent();
    }
  });

  window.addEventListener('DOMContentLoaded', () => {
    updateSessionBanner('준비됨');
    setTimeout(hidePageLoadingOverlay, 1200);
  });

  const apiObj = {
    getSession,
    saveSession,
    clearSession,
    requireSessionOrRedirect,
    isGasConfigured,
    callGasApi,
    loginStudyUser,
    verifySessionWithServer,
    logout,
    changeMyPassword,
    loadUserDataKey,
    saveUserDataKey,
    listPosts,
    createPost,
    updatePostFiles,
    addComment,
    deletePost,
    listSchedules,
    saveSchedule,
    deleteSchedule,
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
    showNotice
  };

  window.ImyongHub = apiObj;
})();
