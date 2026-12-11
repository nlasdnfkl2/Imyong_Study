/* 임용 2차 대비 LibTEACHER+ 공통 모듈: 구글 시트 인증/세션/피드/일정/개인데이터 + MYBOX(/study) */
(function () {
  if (window.ImyongHub) return;

  const GAS_WEBAPP_URL = 'https://script.google.com/macros/s/AKfycbzh-dqt3fzkoToOOHANsu32g53psxnWVtXubTgXyinoHW6jt_uWu1p5CE_QCiQ8iqhf/exec';
  const SESSION_KEY = 'imyong2_gas_session_v1';
  const LOCAL_CACHE_KEY = 'imyong2_local_cache_v1';

  const MYBOX_TOKEN = 'mbx_pat_fe0bca5ee2f04738ac1f8a001fbb9d1c';
  const MYBOX_API_BASE = 'https://open-api.mybox.naver.com/v1/drive';
  const STUDY_FOLDER_NAME = 'study';

  const STUDY_MEMBERS = [
    { userId: '양승민', name: '양승민' },
    { userId: '박은정', name: '박은정' },
    { userId: '이인혜', name: '이인혜' },
    { userId: '문태양', name: '문태양' }
  ];

  function getGasUrl() {
    return GAS_WEBAPP_URL;
  }

  function isGasConfigured() {
    return /^https:\/\/script\.google\.com\/macros\/s\/.+\/exec/i.test(GAS_WEBAPP_URL);
  }

  async function callGasApi(action, payload = {}, method = 'POST') {
    if (!isGasConfigured()) {
      return { ok: false, error: '연동 서비스가 준비되지 않았습니다.' };
    }

    const session = getSession();
    const merged = Object.assign(
      { action },
      session && session.token ? { token: session.token } : {},
      payload
    );

    if (method === 'GET') {
      const qs = new URLSearchParams();
      Object.keys(merged).forEach((k) => {
        if (merged[k] !== undefined && merged[k] !== null) {
          qs.set(k, String(merged[k]));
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

  function showNotice(message, type = 'info', duration = 3200) {
    let container = document.querySelector('.lib-toast-container');
    if (!container) {
      container = document.createElement('div');
      container.className = 'lib-toast-container';
      document.body.appendChild(container);
    }
    const toast = document.createElement('div');
    toast.className = `lib-toast is-${type}`;
    toast.innerHTML = `<span>${escapeHtml(message)}</span>`;
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = '×';
    closeBtn.style.cssText = 'background:#fff;border:2px solid #111;width:22px;height:22px;font-weight:900;cursor:pointer;';
    closeBtn.onclick = () => toast.remove();
    toast.appendChild(closeBtn);
    container.appendChild(toast);
    if (duration > 0) setTimeout(() => toast.remove(), duration);
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatNow() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function toDateYmd(dateObj) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${dateObj.getFullYear()}-${pad(dateObj.getMonth() + 1)}-${pad(dateObj.getDate())}`;
  }

  function saveSession(sessionObj) {
    localStorage.setItem(SESSION_KEY, JSON.stringify(sessionObj));
  }

  function getSession() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && parsed.userId ? parsed : null;
    } catch (_) {
      return null;
    }
  }

  function requireSessionOrRedirect() {
    const s = getSession();
    if (!s) {
      window.location.replace('index.html');
      return null;
    }
    return s;
  }

  async function loginWithGas(userId, password, mode = 'user') {
    const res = await callGasApi('login', { userId, password, mode }, 'POST');
    if (res && res.ok) {
      const sessionData = {
        userId: res.user.userId,
        name: res.user.name,
        role: res.user.role,
        canSave: Boolean(res.canSave),
        token: res.token || '',
        needsProfileCompletion: Boolean(res.needsProfileCompletion),
        isBirthdayToday: Boolean(res.isBirthdayToday),
        loginAt: formatNow()
      };
      saveSession(sessionData);
      return { ok: true, session: sessionData };
    }
    return { ok: false, error: (res && res.error) || '로그인에 실패했습니다.' };
  }

  async function registerWithGas(payload) {
    const res = await callGasApi('register', payload, 'POST');
    if (res && res.ok) {
      const sessionData = {
        userId: res.user.userId,
        name: res.user.name,
        role: res.user.role,
        canSave: true,
        token: res.token || '',
        needsProfileCompletion: false,
        isBirthdayToday: Boolean(res.isBirthdayToday),
        loginAt: formatNow()
      };
      saveSession(sessionData);
      return { ok: true, session: sessionData };
    }
    return { ok: false, error: (res && res.error) || '회원가입에 실패했습니다.' };
  }

  async function logout() {
    const s = getSession();
    if (s && s.token && isGasConfigured()) {
      try {
        await callGasApi('logout', { token: s.token }, 'POST');
      } catch (_) {}
    }
    localStorage.removeItem(SESSION_KEY);
    window.location.href = 'login.html';
  }

  function loadLocalCache() {
    try {
      const raw = localStorage.getItem(LOCAL_CACHE_KEY);
      if (!raw) return { myboxLog: [], memos: [] };
      const parsed = JSON.parse(raw);
      return {
        myboxLog: Array.isArray(parsed.myboxLog) ? parsed.myboxLog : [],
        memos: Array.isArray(parsed.memos) ? parsed.memos : []
      };
    } catch (_) {
      return { myboxLog: [], memos: [] };
    }
  }

  function saveLocalCache(cache) {
    localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(cache));
  }

  async function loadUserDataKey(dataKey) {
    const s = getSession();
    if (!s || !s.token || s.role === 'guest' || !isGasConfigured()) {
      return loadLocalCache()[dataKey] || [];
    }
    try {
      const res = await callGasApi('loadUserData', { dataKey }, 'GET');
      if (res && res.ok && res.items && res.items[dataKey]) {
        return res.items[dataKey].data;
      }
    } catch (_) {}
    return loadLocalCache()[dataKey] || [];
  }

  async function saveUserDataKey(dataKey, data) {
    const cache = loadLocalCache();
    cache[dataKey] = data;
    saveLocalCache(cache);

    const s = getSession();
    if (!s || !s.token || s.role === 'guest' || !isGasConfigured()) {
      return { ok: true, localOnly: true };
    }
    return callGasApi('saveUserData', { dataKey, data }, 'POST');
  }

  async function myboxRequest(path, options = {}) {
    const headers = Object.assign({ Authorization: `Bearer ${MYBOX_TOKEN}` }, options.headers || {});
    return fetch(`${MYBOX_API_BASE}${path}`, Object.assign({}, options, { headers }));
  }

  async function ensureStudyFolderId() {
    try {
      const res = await myboxRequest('/resources?parentId=root');
      if (!res.ok) return null;
      const data = await res.json();
      const children = Array.isArray(data.items) ? data.items : (Array.isArray(data.resources) ? data.resources : []);
      const studyDir = children.find(
        (item) => (item.type === 'folder' || item.isFolder) && String(item.name).toLowerCase() === STUDY_FOLDER_NAME
      );
      if (studyDir && (studyDir.resourceId || studyDir.id)) return studyDir.resourceId || studyDir.id;

      const createRes = await myboxRequest('/folders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: STUDY_FOLDER_NAME, parentId: 'root' })
      });
      if (createRes.ok) {
        const created = await createRes.json();
        return created.resourceId || created.id || null;
      }
    } catch (_) {}
    return null;
  }

  async function uploadFileToMyboxStudy(file, meta = {}) {
    const record = {
      id: `file_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: file.name,
      size: file.size || 0,
      folderPath: '/study',
      resourceId: '',
      uploadedBy: meta.author || '익명',
      isAnonymous: Boolean(meta.isAnonymous),
      category: meta.category || '스터디',
      createdAt: formatNow(),
      cloudStatus: 'local-indexed'
    };

    try {
      const parentId = await ensureStudyFolderId();
      const bodyPayload = { fileName: file.name, fileSize: Math.max(0, Number(file.size || 0)), isOverwrite: true };
      if (parentId) bodyPayload.parentId = parentId;

      const createRes = await myboxRequest('/files', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyPayload)
      });
      if (createRes.ok) {
        const info = await createRes.json();
        record.resourceId = info.resourceId || info.fileId || '';
        if (info.uploadUrl) {
          const formData = new FormData();
          formData.append('Filedata', file, file.name);
          const upRes = await fetch(info.uploadUrl, { method: 'POST', body: formData });
          if (upRes.ok) record.cloudStatus = 'mybox-uploaded';
        }
      }
    } catch (_) {}

    const cache = loadLocalCache();
    cache.myboxLog.unshift(record);
    saveLocalCache(cache);
    return record;
  }

  async function getMyboxDownloadUrl(fileItem) {
    if (fileItem && fileItem.resourceId) {
      try {
        const res = await myboxRequest(`/files/${encodeURIComponent(fileItem.resourceId)}/download`);
        if (res.ok) {
          const data = await res.json();
          if (data && data.downloadUrl) return data.downloadUrl;
        }
      } catch (_) {}
    }
    return '';
  }

  async function renameMyboxResource(fileItem, newName) {
    const cleanName = String(newName || '').trim();
    if (!cleanName) return { ok: false, error: '새 파일명을 입력하세요.' };
    if (fileItem && fileItem.resourceId) {
      try {
        const res = await myboxRequest(`/resources/${encodeURIComponent(fileItem.resourceId)}/rename`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: cleanName })
        });
        if (res.ok) return { ok: true, name: cleanName };
      } catch (_) {}
    }
    return { ok: true, name: cleanName, localOnly: true };
  }

  async function deleteMyboxResource(fileItem) {
    if (fileItem && fileItem.resourceId) {
      try {
        const res = await myboxRequest(`/resources/${encodeURIComponent(fileItem.resourceId)}`, { method: 'DELETE' });
        if (res.status === 204 || res.ok) return { ok: true };
      } catch (_) {}
    }
    return { ok: true, localOnly: true };
  }

  window.ImyongHub = {
    STUDY_MEMBERS,
    getGasUrl,
    isGasConfigured,
    callGasApi,
    loginWithGas,
    registerWithGas,
    getSession,
    saveSession,
    requireSessionOrRedirect,
    logout,
    loadLocalCache,
    saveLocalCache,
    loadUserDataKey,
    saveUserDataKey,
    showNotice,
    escapeHtml,
    formatNow,
    toDateYmd,
    uploadFileToMyboxStudy,
    getMyboxDownloadUrl,
    renameMyboxResource,
    deleteMyboxResource
  };
})();
