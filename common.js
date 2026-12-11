(function () {
  const GAS_WEBAPP_URL = 'https://script.google.com/macros/s/AKfycbzh-dqt3fzkoToOOHANsu32g53psxnWVtXubTgXyinoHW6jt_uWu1p5CE_QCiQ8iqhf/exec';

  const AUTH_STORAGE_KEY = 'libteacher_study_session_v2';
  const MYBOX_INDEX_DATA_KEY = 'mybox_files_index';
  const LOCAL_CACHE_PREFIX = 'libteacher_cache_v2_';
  const MYBOX_FOLDER_PATH = '/study';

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
      localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(sessionObj));
    } catch (_) {}
  }

  function clearSession() {
    try {
      localStorage.removeItem(AUTH_STORAGE_KEY);
    } catch (_) {}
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

  async function callGasApi(action, payload = {}, method = 'POST') {
    if (!isGasConfigured()) {
      return { ok: false, error: 'common.js의 GAS_WEBAPP_URL에 배포된 Apps Script 웹앱 주소를 입력해 주세요.' };
    }

    const s = getSession();
    const merged = Object.assign(
      { action, token: (s && s.token) || '' },
      payload
    );

    if (method === 'GET') {
      const qs = new URLSearchParams();
      Object.keys(merged).forEach((k) => {
        if (merged[k] !== undefined && merged[k] !== null) {
          qs.append(k, typeof merged[k] === 'object' ? JSON.stringify(merged[k]) : String(merged[k]));
        }
      });
      const res = await fetch(`${GAS_WEBAPP_URL}?${qs.toString()}`, { method: 'GET' });
      return res.json();
    }

    const res = await fetch(GAS_WEBAPP_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(merged)
    });
    return res.json();
  }

  /* ==================== 1. 인증 · 계정 API ==================== */
  async function loginStudyUser(userId, password) {
    const res = await callGasApi('login', {
      userId: String(userId || '').trim(),
      password: String(password || '').trim()
    }, 'POST');

    if (!res || !res.ok) {
      return { ok: false, error: (res && res.error) || '로그인에 실패했습니다.' };
    }

    const sessionObj = {
      token: res.token,
      mode: res.mode || (res.user && res.user.role) || 'user',
      role: (res.user && res.user.role) || res.mode || 'user',
      userId: (res.user && res.user.userId) || String(userId).trim(),
      name: (res.user && res.user.name) || String(userId).trim(),
      isBirthdayToday: Boolean(res.isBirthdayToday),
      canSave: Boolean(res.canSave)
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
    const updated = Object.assign({}, s, {
      name: res.user.name,
      role: res.user.role,
      userId: res.user.userId,
      isBirthdayToday: Boolean(res.isBirthdayToday)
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

  /* ==================== 2. 개인 데이터(user_data 시트) ==================== */
  async function loadUserDataKey(dataKey) {
    const res = await callGasApi('loadUserData', { dataKey }, 'POST');
    if (res && res.ok && res.items && res.items[dataKey]) {
      try {
        localStorage.setItem(`${LOCAL_CACHE_PREFIX}${dataKey}`, JSON.stringify(res.items[dataKey].data));
      } catch (_) {}
      return res.items[dataKey].data;
    }
    try {
      const fallback = localStorage.getItem(`${LOCAL_CACHE_PREFIX}${dataKey}`);
      return fallback ? JSON.parse(fallback) : null;
    } catch (_) {
      return null;
    }
  }

  async function saveUserDataKey(dataKey, data) {
    try {
      localStorage.setItem(`${LOCAL_CACHE_PREFIX}${dataKey}`, JSON.stringify(data));
    } catch (_) {}
    return callGasApi('saveUserData', { dataKey, data }, 'POST');
  }

  /* ==================== 3. 피드 · 댓글 · 일정 API ==================== */
  async function listPosts(category = 'ALL') {
    return callGasApi('listPosts', { category }, 'POST');
  }

  async function createPost(postPayload) {
    return callGasApi('createPost', postPayload, 'POST');
  }

  async function addComment(commentPayload) {
    return callGasApi('addComment', commentPayload, 'POST');
  }

  async function deletePost(postId) {
    return callGasApi('deletePost', { postId }, 'POST');
  }

  async function listSchedules() {
    return callGasApi('listSchedules', {}, 'POST');
  }

  async function saveSchedule(schedulePayload) {
    return callGasApi('saveSchedule', schedulePayload, 'POST');
  }

  async function deleteSchedule(id) {
    return callGasApi('deleteSchedule', { id }, 'POST');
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
    const base64Data = await fileToBase64(file);

    const res = await callGasApi('proxyMyboxUpload', {
      fileName: file.name,
      mimeType: file.type || 'application/octet-stream',
      base64Data: base64Data,
      folderPath: folderPath,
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
      const existingList = (await loadUserDataKey(MYBOX_INDEX_DATA_KEY)) || [];
      const nextList = [fileRecord].concat(
        Array.isArray(existingList) ? existingList.filter((x) => x.resourceId !== resourceId) : []
      );
      await saveUserDataKey(MYBOX_INDEX_DATA_KEY, nextList);
    } catch (_) {}

    return fileRecord;
  }

  async function getMyboxDownloadUrl(fileObj) {
    const fileId = String(
      (fileObj && (fileObj.resourceId || fileObj.fileId || fileObj.id)) || ''
    ).trim();
    if (!fileId || !isGasConfigured()) return '';

    const res = await callGasApi('proxyMyboxDownloadUrl', {
      fileId: fileId,
      resourceId: fileId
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
      resourceId: fileId
    }, 'POST');

    if (!res || !res.ok || !res.base64Data) return null;
    const bin = atob(res.base64Data);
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
      const existingList = (await loadUserDataKey(MYBOX_INDEX_DATA_KEY)) || [];
      if (Array.isArray(existingList)) {
        const updated = existingList.map((item) => {
          if (item.resourceId !== resourceId) return item;
          const folder = item.folderPath || MYBOX_FOLDER_PATH;
          return Object.assign({}, item, {
            name: cleanName,
            path: `${folder.replace(/\/$/, '')}/${cleanName}`
          });
        });
        await saveUserDataKey(MYBOX_INDEX_DATA_KEY, updated);
      }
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
      const existingList = (await loadUserDataKey(MYBOX_INDEX_DATA_KEY)) || [];
      if (Array.isArray(existingList)) {
        const filtered = existingList.filter((item) => item.resourceId !== resourceId);
        await saveUserDataKey(MYBOX_INDEX_DATA_KEY, filtered);
      }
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

  function showNotice(message, type = 'info', duration = 2600) {
    let host = document.getElementById('libToastHost');
    if (!host) {
      host = document.createElement('div');
      host.id = 'libToastHost';
      host.className = 'lib-toast-host';
      document.body.appendChild(host);
    }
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

  window.ImyongHub = {
    getSession,
    saveSession,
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
    addComment,
    deletePost,
    listSchedules,
    saveSchedule,
    deleteSchedule,
    uploadFileToMyboxStudy,
    getMyboxDownloadUrl,
    getMyboxFileBlob,
    renameMyboxResource,
    deleteMyboxResource,
    getSavedMyboxFileIndex,
    escapeHtml,
    toDateYmd,
    formatNow,
    showNotice
  };
})();
